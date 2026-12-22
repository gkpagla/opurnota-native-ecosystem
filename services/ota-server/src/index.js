// Opurnota OTA update server (Cloudflare Worker + R2). Serves the expo-updates protocol v1 to the
// Guest and Listener Android apps. Guide (Banglish): docs/release/README.md, section 6.
//
//   GET /manifest/<guest|listener|admin>   update check (headers: expo-platform, expo-channel-name, expo-runtime-version)
//   GET /assets/<sha256 hex>         JS bundle / image / font of an update (immutable)
//   GET /dl/<guest|listener>/<beta|production>/<file>   APK + latest.json (R2 key downloads/...)
//   GET /health                      "ok"
//
// Everything served is written by .github/workflows/ota-update.yml and signed there with the OTA
// code-signing key. This Worker holds no secret: even someone who could write to the bucket
// cannot make phones run code, because the apps reject manifests without a valid signature.
import {
  alreadyCurrent,
  isAssetKey,
  multipartBody,
  parseManifestRequest,
  pointerKey,
  protocolHeaders,
  readPointer,
} from './protocol.js';

// Short per-isolate cache of channel pointers: fewer R2 reads at high traffic.
// A publish or rollback reaches every phone within this time.
const POINTER_TTL_MS = 30_000;
// Keyed by the bucket binding, so each binding (and each test) has its own cache.
const caches_ = new WeakMap();

async function loadPointer(env, key) {
  let pointerCache = caches_.get(env.OTA_BUCKET);
  if (!pointerCache) caches_.set(env.OTA_BUCKET, (pointerCache = new Map()));
  const hit = pointerCache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const obj = await env.OTA_BUCKET.get(key);
  const value = obj ? readPointer(await obj.text()) : null;
  pointerCache.set(key, { value, until: Date.now() + POINTER_TTL_MS });
  return value;
}

function text(status, body, headers = {}) {
  return new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } });
}

async function manifest(request, env, app) {
  const req = parseManifestRequest(app, request.headers);
  if (req.error) return text(400, req.error, protocolHeaders());

  const pointer = await loadPointer(env, pointerKey(req.app, req.channel, req.runtime));
  // Nothing published for this installed version, or the phone already has it: "no update".
  if (!pointer || alreadyCurrent(pointer, req.currentUpdateId)) {
    return new Response(null, { status: 204, headers: protocolHeaders() });
  }

  const boundary = `opurnota-${crypto.randomUUID()}`;
  return new Response(multipartBody(pointer, boundary), {
    status: 200,
    headers: protocolHeaders({ 'content-type': `multipart/mixed; boundary=${boundary}` }),
  });
}

async function asset(request, env, ctx, key) {
  if (!isAssetKey(key)) return text(404, 'not found');
  // Assets never change (named by their SHA-256), so the edge cache can keep them.
  const cache = caches.default;
  const cached = await cache.match(request);
  if (cached) return cached;

  const obj = await env.OTA_BUCKET.get(`assets/${key}`);
  if (!obj) return text(404, 'not found');
  const res = new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType || 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
      etag: obj.httpEtag,
    },
  });
  ctx.waitUntil(cache.put(request, res.clone()));
  return res;
}

// APK downloads: only whitelisted names, so nothing else in the bucket can be read.
const DL_FILE = /^(latest\.json|opurnota-(guest|listener)-[0-9A-Za-z.\-]+\.apk(\.sha256)?)$/;

async function download(request, env, parts) {
  const [, app, channel, file] = parts;
  if (!['guest', 'listener'].includes(app) || !['beta', 'production'].includes(channel) || !DL_FILE.test(file)) {
    return text(404, 'not found');
  }
  const key = `downloads/${app}/${channel}/${file}`;
  const range = request.headers.get('range');
  const m = range && /^bytes=(\d+)-(\d*)$/.exec(range);
  let obj;
  if (m) {
    const head = await env.OTA_BUCKET.head(key);
    if (!head) return text(404, 'not found');
    const start = Number(m[1]);
    const end = m[2] ? Math.min(Number(m[2]), head.size - 1) : head.size - 1;
    if (start > end) return text(416, 'bad range', { 'content-range': `bytes */${head.size}` });
    obj = await env.OTA_BUCKET.get(key, { range: { offset: start, length: end - start + 1 } });
    if (!obj) return text(404, 'not found');
    return new Response(obj.body, {
      status: 206,
      headers: {
        'content-type': head.httpMetadata?.contentType || 'application/octet-stream',
        'content-range': `bytes ${start}-${end}/${head.size}`,
        'content-length': String(end - start + 1),
        'accept-ranges': 'bytes',
      },
    });
  }
  obj = await env.OTA_BUCKET.get(key);
  if (!obj) return text(404, 'not found');
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType || 'application/octet-stream',
      'content-length': String(obj.size),
      'accept-ranges': 'bytes',
      // latest.json must always be fresh; versioned APK files never change.
      'cache-control': file === 'latest.json' ? 'no-cache, max-age=0' : 'public, max-age=31536000, immutable',
      etag: obj.httpEtag,
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'method not allowed');
    const parts = url.pathname.split('/').filter(Boolean);
    try {
      if (parts.length === 1 && parts[0] === 'health') return text(200, 'ok');
      if (parts.length === 2 && parts[0] === 'manifest') return await manifest(request, env, parts[1]);
      if (parts.length === 2 && parts[0] === 'assets') return await asset(request, env, ctx, parts[1]);
      if (parts.length === 4 && parts[0] === 'dl') return await download(request, env, parts);
      return text(404, 'not found');
    } catch (error) {
      console.error('ota-server error', error);
      // A failing check never breaks the app: it keeps running the code it has.
      return text(500, 'server error', protocolHeaders());
    }
  },
};
