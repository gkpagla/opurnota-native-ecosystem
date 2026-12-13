// Prints release details for a tag as GitHub Actions outputs (key=value lines).
// Usage: node scripts/release/release-info.mjs guest-v1.4.2-beta.3
import { parseReleaseTag } from '../../packages/shared-core/src/app-release.ts';

const tag = process.argv[2] ?? '';
try {
  const r = parseReleaseTag(tag);
  const out = {
    tag: tag.replace(/^refs\/tags\//, ''),
    app: r.app,
    workspace: `apps/${r.app}-app`,
    channel: r.channel,
    version: r.version,
    version_code: String(r.versionCode),
    prerelease: String(r.channel === 'beta'),
    apk_name: `opurnota-${r.app}-${r.version}.apk`,
  };
  for (const [k, v] of Object.entries(out)) console.log(`${k}=${v}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
