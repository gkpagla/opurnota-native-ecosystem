import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReleaseTag, versionCodeFor, readUpdateManifest, updateStatus, updateManifestPath } from './app-release.ts';

test('release tags: production and beta, versionCode order', () => {
  const prod = parseReleaseTag('guest-v1.4.2');
  assert.deepEqual([prod.app, prod.channel, prod.version, prod.versionCode], ['guest', 'production', '1.4.2', 1_040_299]);
  const beta = parseReleaseTag('refs/tags/listener-v1.4.2-beta.3');
  assert.deepEqual([beta.app, beta.channel, beta.version, beta.versionCode], ['listener', 'beta', '1.4.2-beta.3', 1_040_203]);
  assert.ok(parseReleaseTag('guest-v1.4.1').versionCode < beta.versionCode);
  assert.ok(beta.versionCode < prod.versionCode);
  assert.ok(parseReleaseTag('guest-v1.4.2-beta.4').versionCode > beta.versionCode);
  assert.equal(parseReleaseTag('guest-v1.0.0').versionCode, 1_000_099);
});

test('release tags: bad input is refused', () => {
  for (const bad of ['v1.2.3', 'guest-1.2.3', 'guest-v1.2', 'admin-v1.2.3', 'guest-v1.100.0', 'guest-v1.2.3-rc.1', 'guest-v1.2.3-beta.0', 'guest-v1.2.3-beta.99']) {
    assert.throws(() => parseReleaseTag(bad), undefined, bad);
  }
  assert.throws(() => versionCodeFor(2101, 0, 0, null));
});

const manifest = {
  app: 'guest', channel: 'beta', version: '1.4.2-beta.3', versionCode: 1_040_203, minSupportedVersionCode: 1_030_000,
  apkUrl: 'https://downloads.example/guest/beta/opurnota-guest-1.4.2-beta.3.apk', sha256: 'a'.repeat(64), sizeBytes: 1, releasedAt: '2026-12-14T00:00:00Z', notes: '',
};

test('update manifest: validated against app and channel', () => {
  assert.ok(readUpdateManifest(manifest, { app: 'guest', channel: 'beta' }));
  assert.equal(readUpdateManifest(manifest, { app: 'listener', channel: 'beta' }), null);
  assert.equal(readUpdateManifest(manifest, { app: 'guest', channel: 'production' }), null);
  assert.equal(readUpdateManifest({ ...manifest, apkUrl: 'http://x/a.apk' }, { app: 'guest', channel: 'beta' }), null);
  assert.equal(readUpdateManifest({ ...manifest, sha256: 'xyz' }, { app: 'guest', channel: 'beta' }), null);
  assert.equal(readUpdateManifest('nope', { app: 'guest', channel: 'beta' }), null);
  assert.equal(updateManifestPath('listener', 'production'), 'listener/production/latest.json');
});

test('update status: none, optional, required', () => {
  const m = readUpdateManifest(manifest, { app: 'guest', channel: 'beta' });
  assert.equal(updateStatus(1_040_203, m).kind, 'none');
  assert.equal(updateStatus(1_040_299, m).kind, 'none');
  assert.equal(updateStatus(1_030_000, m).kind, 'optional');
  assert.equal(updateStatus(1_020_099, m).kind, 'required');
  assert.equal(updateStatus(0, m).kind, 'none');
  assert.equal(updateStatus(1_000_000, null).kind, 'none');
});
