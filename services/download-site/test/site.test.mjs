import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

function env(files) {
  const obj = (key) => ({
    size: files[key].length, httpEtag: '"e"', range: undefined, body: files[key],
    writeHttpMetadata() {},
  });
  return {
    ASSETS: { fetch: async () => new Response('PAGE') },
    DOWNLOADS: {
      get: async (key) => (key in files ? obj(key) : null),
      head: async (key) => (key in files ? { ...obj(key), body: undefined } : null),
    },
  };
}
const files = { 'guest/production/latest.json': '{"a":1}', 'listener/beta/opurnota-listener-1.0.0-beta.1.apk': 'APK' };
const req = (p, method = 'GET') => new Request(`https://downloads.example${p}`, { method });

test('page and health', async () => {
  assert.equal(await (await worker.fetch(req('/'), env(files))).text(), 'PAGE');
  assert.equal(await (await worker.fetch(req('/?channel=beta'), env(files))).text(), 'PAGE');
  assert.equal(await (await worker.fetch(req('/health'), env(files))).text(), 'ok');
});

test('latest.json: json, never cached', async () => {
  const r = await worker.fetch(req('/guest/production/latest.json'), env(files));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /application\/json/);
  assert.match(r.headers.get('cache-control'), /no-cache/);
  assert.equal(await r.text(), '{"a":1}');
});

test('apk: download headers, HEAD, 404', async () => {
  const r = await worker.fetch(req('/listener/beta/opurnota-listener-1.0.0-beta.1.apk'), env(files));
  assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.match(r.headers.get('content-disposition'), /attachment/);
  assert.match(r.headers.get('cache-control'), /immutable/);
  const h = await worker.fetch(req('/listener/beta/opurnota-listener-1.0.0-beta.1.apk', 'HEAD'), env(files));
  assert.equal(h.status, 200);
  assert.equal(h.headers.get('content-length'), '3');
  assert.equal((await worker.fetch(req('/guest/beta/latest.json'), env(files))).status, 404);
});

test('only release paths reach the bucket; no writes', async () => {
  for (const p of ['/admin/production/latest.json', '/guest/staging/latest.json', '/guest/production/../x', '/guest/production/.env']) {
    assert.equal(await (await worker.fetch(req(p), env(files))).text(), 'PAGE', p);
  }
  assert.equal((await worker.fetch(req('/guest/production/latest.json', 'PUT'), env(files))).status, 405);
});
