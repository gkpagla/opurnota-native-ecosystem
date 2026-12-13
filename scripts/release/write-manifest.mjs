// Writes latest.json for the in-app update check and the download page.
// Usage: node scripts/release/write-manifest.mjs <tag> <apk file> <apk public url> <min supported versionCode> <out file> [notes]
import { createHash } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { parseReleaseTag, readUpdateManifest } from '../../packages/shared-core/src/app-release.ts';

const [tag, apk, apkUrl, minRaw, outFile, notes = ''] = process.argv.slice(2);
const r = parseReleaseTag(tag ?? '');
const min = Number(minRaw || 0);
if (!Number.isInteger(min) || min < 0 || min > r.versionCode) {
  console.error(`min supported versionCode must be 0..${r.versionCode} (got "${minRaw}")`);
  process.exit(1);
}
const manifest = {
  app: r.app,
  channel: r.channel,
  version: r.version,
  versionCode: r.versionCode,
  minSupportedVersionCode: min,
  apkUrl,
  sha256: createHash('sha256').update(readFileSync(apk)).digest('hex'),
  sizeBytes: statSync(apk).size,
  releasedAt: new Date().toISOString(),
  notes,
};
// Same validation the apps use, so a bad manifest fails here and never reaches phones.
if (!readUpdateManifest(manifest, { app: r.app, channel: r.channel })) {
  console.error('Manifest failed validation (apkUrl must be https).');
  process.exit(1);
}
writeFileSync(outFile, JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify(manifest, null, 2));
