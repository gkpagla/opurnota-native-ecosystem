// node --test services/ota-server/test/*.test.mjs
// Checks the publish script and the Worker together: what the workflow writes to R2 is what the
// Worker serves, and the signature in the response verifies the exact manifest bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate, createHash, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../../../scripts/ota/build-update.mjs';
import { appendEntry, previousUpdate } from '../../../scripts/ota/history.mjs';
import worker from '../src/index.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY = privateKey.export({ type: 'pkcs1', format: 'pem' });
const BASE = 'https://ota.example.workers.dev';

function fakeExport() {
  const dir = mkdtempSync(join(tmpdir(), 'ota-'));
  mkdirSync(join(dir, '_expo/static/js/android'), { recursive: true });
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, '_expo/static/js/android/index-abc.hbc'), 'bundle-bytes');
  writeFileSync(join(dir, 'assets/111'), 'png-bytes');
  writeFileSync(join(dir, 'assets/222'), 'ttf-bytes');
  writeFileSync(join(dir, 'metadata.json'), JSON.stringify({
    version: 0,
    bundler: 'metro',
    fileMetadata: { android: { bundle: '_expo/static/js/android/index-abc.hbc', assets: [
      { path: 'assets/111', ext: 'png' }, { path: 'assets/222', ext: 'ttf' }, { path: 'assets/111', ext: 'png' },
    ] } },
  }));
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ name: 'অপূর্নতা', slug: 'opurnota-guest', runtimeVersion: '1.0.0' }));
  return dir;
}

/** In-memory R2 bucket fed from the workflow's upload lists. */
function bucketFrom(...builds) {
  const store = new Map();
  for (const { out, prefix } of builds) {
    for (const line of readFileSync(join(out, 'uploads.tsv'), 'utf8').split('\n').filter(Boolean)) {
      const [file, key, type] = line.split('\t');
      store.set(key, { data: readFileSync(file), type });
    }
    store.set(`${prefix}/current.json`, { data: readFileSync(join(out, 'pointer.json')), type: 'application/json' });
  }
  return {
    store,
    async get(key) {
      const o = store.get(key);
      if (!o) return null;
      return { body: o.data, text: async () => o.data.toString('utf8'), httpMetadata: { contentType: o.type }, httpEtag: '"x"' };
    },
  };
}

globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
const ctx = { waitUntil() {} };

function req(path, headers = {}) {
  return new Request(`${BASE}${path}`, { headers: { 'expo-platform': 'android', 'expo-protocol-version': '1', ...headers } });
}

function parseMultipart(res, text) {
  const boundary = res.headers.get('content-type').match(/boundary=(.+)$/)[1];
  return text.split(`--${boundary}`).slice(1, -1).map((chunk) => {
    const raw = chunk.replace(/^\r\n/, '').replace(/\r\n$/, '');
    const [head, ...body] = raw.split('\r\n\r\n');
    const headers = Object.fromEntries(head.split('\r\n').map((l) => [l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]));
    return { headers, body: body.join('\r\n\r\n') };
  });
}

function verifySig(header, body, key = publicKey) {
  const sig = header.match(/sig="([^"]+)"/)[1];
  assert.match(header, /keyid="main"/);
  return verify('sha256', Buffer.from(body, 'utf8'), key, Buffer.from(sig, 'base64'));
}

test('publish: manifest lists bundle + unique assets with sha256 hashes, served signed by the Worker', async () => {
  const dir = fakeExport();
  const out = join(dir, 'out');
  const r = build({ mode: 'publish', dist: dir, 'expo-config': join(dir, 'config.json'), 'base-url': `${BASE}/`, runtime: '1.0.0', out }, KEY);
  const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  assert.equal(manifest.id, r.id);
  assert.equal(manifest.runtimeVersion, '1.0.0');
  assert.equal(manifest.assets.length, 2);
  const hex = createHash('sha256').update('bundle-bytes').digest('hex');
  assert.equal(manifest.launchAsset.key, hex);
  assert.equal(manifest.launchAsset.url, `${BASE}/assets/${hex}`);
  assert.equal(manifest.launchAsset.hash, createHash('sha256').update('bundle-bytes').digest('base64url'));
  assert.equal(manifest.assets[0].fileExtension, '.png');
  assert.equal(manifest.extra.expoClient.slug, 'opurnota-guest');

  const env = { OTA_BUCKET: bucketFrom({ out, prefix: 'channels/guest/beta/1.0.0' }) };
  const res = await worker.fetch(req('/manifest/guest', { 'expo-channel-name': 'beta', 'expo-runtime-version': '1.0.0' }), env, ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('expo-protocol-version'), '1');
  assert.equal(res.headers.get('expo-sfv-version'), '0');
  const parts = parseMultipart(res, await res.text());
  assert.match(parts[0].headers['content-disposition'], /name="manifest"/);
  assert.equal(parts[0].body, readFileSync(join(out, 'manifest.json'), 'utf8'));
  assert.ok(verifySig(parts[0].headers['expo-signature'], parts[0].body), 'signature must verify the exact bytes');
  assert.match(parts[1].headers['content-disposition'], /name="extensions"/);

  const asset = await worker.fetch(req(`/assets/${hex}`), env, ctx);
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('content-type'), 'application/javascript');
  assert.equal(await asset.text(), 'bundle-bytes');

  // Phone already on this update: 204, no body.
  const same = await worker.fetch(req('/manifest/guest', { 'expo-channel-name': 'beta', 'expo-runtime-version': '1.0.0', 'expo-current-update-id': r.id }), env, ctx);
  assert.equal(same.status, 204);
  assert.equal(same.headers.get('expo-protocol-version'), '1');
});

test('Worker keeps apps, channels and versions apart and rejects bad requests', async () => {
  const dir = fakeExport();
  const out = join(dir, 'out');
  build({ mode: 'publish', dist: dir, 'expo-config': join(dir, 'config.json'), 'base-url': BASE, runtime: '1.0.0', out }, KEY);
  const env = { OTA_BUCKET: bucketFrom({ out, prefix: 'channels/guest/beta/1.0.0' }) };
  const h = (o) => ({ 'expo-channel-name': 'beta', 'expo-runtime-version': '1.0.0', ...o });
  assert.equal((await worker.fetch(req('/manifest/listener', h({})), env, ctx)).status, 204);
  assert.equal((await worker.fetch(req('/manifest/guest', h({ 'expo-channel-name': 'production' })), env, ctx)).status, 204);
  assert.equal((await worker.fetch(req('/manifest/guest', h({ 'expo-runtime-version': '1.0.1' })), env, ctx)).status, 204);
  assert.equal((await worker.fetch(req('/manifest/guest', h({ 'expo-channel-name': 'dev' })), env, ctx)).status, 400);
  assert.equal((await worker.fetch(req('/manifest/guest', h({ 'expo-runtime-version': '../x' })), env, ctx)).status, 400);
  // The admin app has its own channel path: a Guest update is never served to it.
  assert.equal((await worker.fetch(req('/manifest/admin', h({})), env, ctx)).status, 204);
  assert.equal((await worker.fetch(req('/manifest/other', h({})), env, ctx)).status, 400);
  assert.equal((await worker.fetch(req('/assets/../channels'), env, ctx)).status, 404);
  assert.equal((await worker.fetch(req('/assets/abc'), env, ctx)).status, 404);
  assert.equal((await worker.fetch(new Request(`${BASE}/manifest/guest`, { method: 'POST' }), env, ctx)).status, 405);
  assert.equal(await (await worker.fetch(req('/health'), env, ctx)).text(), 'ok');
});

test('rollbacks: republish gets a newer id/time; roll-back-to-APK is a signed directive', async () => {
  const dir = fakeExport();
  const first = build({ mode: 'publish', dist: dir, 'expo-config': join(dir, 'config.json'), 'base-url': BASE, runtime: '1.0.0', out: join(dir, 'a') }, KEY);
  const old = JSON.parse(readFileSync(join(dir, 'a/manifest.json'), 'utf8'));
  await new Promise((r) => setTimeout(r, 5));
  const again = build({ mode: 'republish', from: join(dir, 'a/manifest.json'), 'base-url': BASE, runtime: '1.0.0', out: join(dir, 'b') }, KEY);
  const m = JSON.parse(readFileSync(join(dir, 'b/manifest.json'), 'utf8'));
  assert.notEqual(m.id, first.id);
  assert.ok(new Date(m.createdAt) > new Date(old.createdAt), 'phones only move to a newer createdAt');
  assert.deepEqual(m.launchAsset, old.launchAsset);
  assert.equal(m.metadata.republishedFrom, first.id);
  assert.equal(readFileSync(join(dir, 'b/uploads.tsv'), 'utf8'), '', 'no asset uploads needed');
  assert.throws(() => build({ mode: 'republish', from: join(dir, 'a/manifest.json'), 'base-url': BASE, runtime: '2.0.0', out: join(dir, 'c') }, KEY));

  build({ mode: 'embedded', 'base-url': BASE, runtime: '1.0.0', out: join(dir, 'd') }, KEY);
  const env = { OTA_BUCKET: bucketFrom({ out: join(dir, 'd'), prefix: 'channels/guest/production/1.0.0' }) };
  const res = await worker.fetch(req('/manifest/guest', { 'expo-channel-name': 'production', 'expo-runtime-version': '1.0.0' }), env, ctx);
  const [part] = parseMultipart(res, await res.text());
  assert.match(part.headers['content-disposition'], /name="directive"/);
  const directive = JSON.parse(part.body);
  assert.equal(directive.type, 'rollBackToEmbedded');
  assert.ok(Date.parse(directive.parameters.commitTime));
  assert.ok(verifySig(part.headers['expo-signature'], part.body));
});

test('history picks the update before the current one', () => {
  let h = [];
  h = appendEntry(h, { id: 'a', kind: 'publish' }, 'm', 'c');
  assert.throws(() => previousUpdate(h));
  h = appendEntry(h, { id: 'b', kind: 'publish' }, 'm', 'c');
  assert.equal(previousUpdate(h), 'a');
  h = appendEntry(h, { id: 'c', kind: 'embedded' }, 'm', 'c');
  h = appendEntry(h, { id: 'd', kind: 'publish' }, 'm', 'c');
  assert.throws(() => previousUpdate(h));
});

test('committed code-signing certificate is a valid code-signing cert with an RSA key', () => {
  const pem = readFileSync(join(root, 'scripts/ota/code-signing-certificate.pem'), 'utf8');
  const cert = new X509Certificate(pem);
  assert.ok(new Date(cert.validTo) > new Date('2040-01-01'));
  assert.equal(cert.publicKey.asymmetricKeyType, 'rsa');
  assert.ok(cert.keyUsage?.includes('1.3.6.1.5.5.7.3.3'), 'needs the codeSigning extended key usage');
});
