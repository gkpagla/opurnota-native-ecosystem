// Group chat media Worker. Only an admin can upload (checked by the database, as the caller).
// Files: <uuid>.jpg / <uuid>-t.jpg (photo, video poster) and <uuid>.mp4 (video, uploaded in parts).
// Anyone with the link can view (the link is a random uuid); files delete themselves after 7 days.
interface Env {
  MEDIA_BUCKET: R2Bucket; OTA_BUCKET: R2Bucket; REC_BUCKET: R2Bucket;
  SUPABASE_URL: string; SUPABASE_ANON_KEY: string; ADMIN_ORIGIN: string;
}
const GB = 1024 * 1024 * 1024;
const CAP = 9 * GB; // R2 free storage is 10 GB per account: stop at 9
const KEEP_MS = 7 * 24 * 3600 * 1000;
const MAX_PART = 40 * 1024 * 1024;
const MAX_IMAGE = 25 * 1024 * 1024;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const KEY = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}(?:-t)?\.(?:jpg|mp4)$/i;

const cors = (env: Env, origin: string | null) => ({
  'Access-Control-Allow-Origin': origin === env.ADMIN_ORIGIN ? origin : 'null',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', Vary: 'Origin',
});
const json = (env: Env, req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(env, req.headers.get('Origin')) } });

/** The database decides: true only for an admin who may manage settings (Group chat menu). */
async function isAdmin(env: Env, jwt: string): Promise<boolean> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/admin_story_media_gate`, {
    method: 'POST', headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' }, body: '{}',
  });
  return r.ok && (await r.text()).trim() === 'true';
}

async function bucketBytes(bucket: R2Bucket): Promise<number> {
  let total = 0; let cursor: string | undefined;
  for (let page = 0; page < 200; page++) {
    const list = await bucket.list({ cursor, limit: 1000 });
    for (const o of list.objects) total += o.size;
    if (!list.truncated) break;
    cursor = list.cursor;
  }
  return total;
}
async function usage(env: Env) {
  const [media, ota, rec] = await Promise.all([bucketBytes(env.MEDIA_BUCKET), bucketBytes(env.OTA_BUCKET), bucketBytes(env.REC_BUCKET)]);
  return { cap: CAP, used: media + ota + rec, media, ota, rec };
}

async function sweep(env: Env) {
  const cutoff = Date.now() - KEEP_MS; let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const list = await env.MEDIA_BUCKET.list({ cursor, limit: 1000 });
    const old = list.objects.filter(o => o.uploaded.getTime() < cutoff).map(o => o.key);
    if (old.length) await env.MEDIA_BUCKET.delete(old);
    if (!list.truncated) break;
    cursor = list.cursor;
  }
}

function mediaResponse(req: Request, obj: R2ObjectBody, key: string) {
  const headers = new Headers({
    'Content-Type': key.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg', 'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*', ETag: obj.httpEtag,
  });
  const range = req.headers.get('Range');
  const r = obj.range as { offset?: number; length?: number } | undefined;
  if (range && r && r.offset !== undefined && r.length !== undefined) {
    headers.set('Content-Range', `bytes ${r.offset}-${r.offset + r.length - 1}/${obj.size}`);
    headers.set('Content-Length', String(r.length));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set('Content-Length', String(obj.size));
  return new Response(obj.body, { headers });
}

export default {
  async scheduled(_e: ScheduledController, env: Env) { await sweep(env); },
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req.headers.get('Origin')) });

    // Public view: /m/<key>
    if (req.method === 'GET' && url.pathname.startsWith('/m/')) {
      const key = decodeURIComponent(url.pathname.slice(3));
      if (!KEY.test(key)) return new Response('not found', { status: 404 });
      const obj = await env.MEDIA_BUCKET.get(key, { range: req.headers });
      if (!obj) return new Response('gone', { status: 404, headers: { 'Access-Control-Allow-Origin': '*' } });
      return mediaResponse(req, obj as R2ObjectBody, key);
    }

    // Everything else: admin only.
    const jwt = req.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!jwt || !(await isAdmin(env, jwt))) return json(env, req, { error: 'auth' }, 401);
    try {
      if (req.method === 'GET' && url.pathname === '/usage') return json(env, req, await usage(env));

      // Photo or video poster: one request.
      if (req.method === 'PUT' && url.pathname === '/put') {
        const key = url.searchParams.get('key') ?? '';
        const size = Number(req.headers.get('Content-Length'));
        if (!KEY.test(key) || !key.endsWith('.jpg') || !req.body || !Number.isSafeInteger(size) || size <= 0 || size > MAX_IMAGE) {
          return json(env, req, { error: 'bad_upload' }, 400);
        }
        if ((await usage(env)).used + size > CAP) return json(env, req, { error: 'cap' }, 413);
        await env.MEDIA_BUCKET.put(key, req.body, { httpMetadata: { contentType: 'image/jpeg' } });
        return json(env, req, { ok: true });
      }

      // Video: multipart, so there is no size limit per file (only the 9 GB total).
      if (req.method === 'POST' && url.pathname === '/mp/start') {
        const { id, size } = await req.json() as { id?: string; size?: number };
        if (!id || !UUID.test(id) || !Number.isSafeInteger(size) || (size as number) <= 0) return json(env, req, { error: 'bad_request' }, 400);
        if ((await usage(env)).used + (size as number) > CAP) return json(env, req, { error: 'cap' }, 413);
        const up = await env.MEDIA_BUCKET.createMultipartUpload(id + '.mp4', { httpMetadata: { contentType: 'video/mp4' } });
        return json(env, req, { uploadId: up.uploadId });
      }
      if (req.method === 'PUT' && url.pathname === '/mp/part') {
        const id = url.searchParams.get('id') ?? ''; const uploadId = url.searchParams.get('uploadId') ?? '';
        const n = Number(url.searchParams.get('n')); const size = Number(req.headers.get('Content-Length'));
        if (!UUID.test(id) || !uploadId || !Number.isInteger(n) || n < 1 || n > 10000 || !req.body ||
          !Number.isSafeInteger(size) || size <= 0 || size > MAX_PART) return json(env, req, { error: 'bad_upload' }, 400);
        const part = await env.MEDIA_BUCKET.resumeMultipartUpload(id + '.mp4', uploadId).uploadPart(n, req.body);
        return json(env, req, { etag: part.etag });
      }
      if (req.method === 'POST' && url.pathname === '/mp/done') {
        const { id, uploadId, parts } = await req.json() as { id?: string; uploadId?: string; parts?: R2UploadedPart[] };
        if (!id || !UUID.test(id) || !uploadId || !Array.isArray(parts) || !parts.length) return json(env, req, { error: 'bad_request' }, 400);
        const obj = await env.MEDIA_BUCKET.resumeMultipartUpload(id + '.mp4', uploadId).complete(parts);
        return json(env, req, { size: obj.size });
      }
      if (req.method === 'POST' && url.pathname === '/mp/abort') {
        const { id, uploadId } = await req.json() as { id?: string; uploadId?: string };
        if (!id || !UUID.test(id) || !uploadId) return json(env, req, { error: 'bad_request' }, 400);
        await env.MEDIA_BUCKET.resumeMultipartUpload(id + '.mp4', uploadId).abort();
        return json(env, req, { ok: true });
      }
      // Moderation: remove the files of a message the admin deleted.
      if (req.method === 'POST' && url.pathname === '/del') {
        const { keys } = await req.json() as { keys?: string[] };
        const list = Array.isArray(keys) ? keys.filter(k => typeof k === 'string' && KEY.test(k)).slice(0, 4) : [];
        if (list.length) await env.MEDIA_BUCKET.delete(list);
        return json(env, req, { ok: true, deleted: list.length });
      }
      return json(env, req, { error: 'not_found' }, 404);
    } catch (e) {
      return json(env, req, { error: 'failed', detail: String(e).slice(0, 200) }, 500);
    }
  },
};
