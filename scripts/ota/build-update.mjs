#!/usr/bin/env node
// Builds a signed OTA update for the self-hosted server in services/ota-server (Cloudflare R2).
// Used by .github/workflows/ota-update.yml. Guide (Banglish): docs/release/README.md, section 6.
//
// Modes (all write into --out):
//   publish   --dist <expo export dir> --expo-config <expo config --json file>
//             new update from a fresh `npx expo export --platform android`
//   republish --from <manifest.json of an older update>
//             same code as an older update, with a new id and time, so phones that took a bad
//             update go back to it (phones only move to a NEWER createdAt)
//   embedded  roll every phone back to the code inside the installed APK
//
// Common: --base-url <OTA server URL> --runtime <runtime version> --out <dir>
// The private key comes from env OTA_CODE_SIGNING_PRIVATE_KEY (PEM). Without it nothing is built:
// the apps reject unsigned updates.
//
// Output:
//   uploads.tsv    <local file>\t<R2 key>\t<content type>   (assets first, pointer last)
//   manifest.json  the exact signed body (publish/republish)
//   pointer.json   what the server serves for this channel + runtime
//   update.json    { id, kind, createdAt } for the run log and history
import { createHash, createPrivateKey, randomUUID, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
  json: 'application/json', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4',
  html: 'text/html', txt: 'text/plain',
};

function args(argv) {
  const out = { mode: argv[0] };
  for (let i = 1; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--')) throw new Error(`Unexpected argument ${argv[i]}`);
    out[argv[i].slice(2)] = argv[i + 1];
  }
  return out;
}

function need(o, k) {
  if (!o[k]) throw new Error(`--${k} is required`);
  return o[k];
}

export function b64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function signBody(body, privateKeyPem) {
  const key = createPrivateKey(privateKeyPem);
  const sig = sign('sha256', Buffer.from(body, 'utf8'), key).toString('base64');
  return `sig="${sig}", keyid="main"`;
}

function assetEntry(file, ext, contentType, baseUrl, uploads, isLaunch) {
  const bytes = readFileSync(file);
  const hex = createHash('sha256').update(bytes).digest('hex');
  uploads.push([file, `assets/${hex}`, contentType]);
  return {
    hash: b64url(createHash('sha256').update(bytes).digest()),
    key: hex,
    contentType,
    ...(isLaunch ? {} : { fileExtension: `.${ext}` }),
    url: `${baseUrl}/assets/${hex}`,
  };
}

/** Manifest from `expo export` output (metadata.json lists the bundle and assets). */
export function manifestFromExport({ dist, expoConfig, baseUrl, runtime, id, createdAt }, uploads) {
  const meta = JSON.parse(readFileSync(join(dist, 'metadata.json'), 'utf8'));
  const android = meta?.fileMetadata?.android;
  if (!android?.bundle) throw new Error('metadata.json has no android bundle. Run: npx expo export --platform android');
  const launchAsset = assetEntry(join(dist, android.bundle), 'bundle', 'application/javascript', baseUrl, uploads, true);
  const seen = new Set();
  const assets = [];
  for (const a of android.assets || []) {
    const ext = String(a.ext || '').toLowerCase();
    const entry = assetEntry(join(dist, a.path), ext, MIME[ext] || 'application/octet-stream', baseUrl, uploads, false);
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    assets.push(entry);
  }
  return { id, createdAt, runtimeVersion: runtime, launchAsset, assets, metadata: {}, extra: { expoClient: expoConfig } };
}

export function build(o, privateKeyPem) {
  const baseUrl = need(o, 'base-url').replace(/\/+$/, '');
  if (!/^https:\/\//.test(baseUrl)) throw new Error('--base-url must start with https://');
  const runtime = need(o, 'runtime');
  const out = resolve(need(o, 'out'));
  mkdirSync(out, { recursive: true });
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const uploads = [];
  let pointer;

  if (o.mode === 'publish' || o.mode === 'republish') {
    let manifest;
    if (o.mode === 'publish') {
      const expoConfig = JSON.parse(readFileSync(need(o, 'expo-config'), 'utf8'));
      manifest = manifestFromExport({ dist: need(o, 'dist'), expoConfig, baseUrl, runtime, id, createdAt }, uploads);
    } else {
      const old = JSON.parse(readFileSync(need(o, 'from'), 'utf8'));
      if (old.runtimeVersion !== runtime) throw new Error(`Update is for runtime ${old.runtimeVersion}, not ${runtime}.`);
      // Assets are already in R2 (named by hash); only the manifest is new.
      manifest = { ...old, id, createdAt, metadata: { ...(old.metadata || {}), republishedFrom: old.id } };
    }
    const body = JSON.stringify(manifest);
    writeFileSync(join(out, 'manifest.json'), body);
    pointer = { kind: 'manifest', updateId: id, body, signature: signBody(body, privateKeyPem) };
  } else if (o.mode === 'embedded') {
    const body = JSON.stringify({ type: 'rollBackToEmbedded', parameters: { commitTime: createdAt } });
    pointer = { kind: 'directive', updateId: id, body, signature: signBody(body, privateKeyPem) };
  } else {
    throw new Error('Mode must be publish, republish or embedded.');
  }

  writeFileSync(join(out, 'pointer.json'), JSON.stringify(pointer));
  writeFileSync(join(out, 'update.json'), JSON.stringify({ id, kind: o.mode, createdAt, runtime }));
  const tsv = uploads.map((u) => u.join('\t'));
  writeFileSync(join(out, 'uploads.tsv'), tsv.length ? `${tsv.join('\n')}\n` : '');
  return { id, pointer, uploads };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const key = process.env.OTA_CODE_SIGNING_PRIVATE_KEY || '';
    if (!key.includes('PRIVATE KEY')) throw new Error('OTA_CODE_SIGNING_PRIVATE_KEY is missing: refusing to build an unsigned update.');
    const r = build(args(process.argv.slice(2)), key);
    console.log(`update_id=${r.id}`);
    console.log(`asset_count=${r.uploads.length}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
