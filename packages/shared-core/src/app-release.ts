/**
 * Android APK release rules shared by the release workflow, the apps and the download page.
 *
 * Tags: `guest-v1.4.2` (production) or `guest-v1.4.2-beta.3` (beta); same for `listener-`.
 * versionCode = major*1_000_000 + minor*10_000 + patch*100 + (beta ? betaNumber : 99),
 * so every beta of 1.4.2 sorts below the production 1.4.2 and above 1.4.1.
 */

export type ReleaseApp = 'guest' | 'listener' | 'admin';
export type ReleaseChannel = 'beta' | 'production';

export interface ReleaseVersion {
  app: ReleaseApp;
  channel: ReleaseChannel;
  /** Human version shown in the app, e.g. "1.4.2" or "1.4.2-beta.3". */
  version: string;
  versionCode: number;
  major: number;
  minor: number;
  patch: number;
  beta: number | null;
}

/** What the release workflow publishes as `latest.json` for one app and channel. */
export interface UpdateManifest {
  app: ReleaseApp;
  channel: ReleaseChannel;
  version: string;
  versionCode: number;
  /** Installs below this versionCode must update before they can continue. 0 = never forced. */
  minSupportedVersionCode: number;
  apkUrl: string;
  sha256: string;
  sizeBytes: number;
  releasedAt: string;
  notes: string;
}

export type UpdateStatus =
  | { kind: 'none' }
  | { kind: 'optional'; manifest: UpdateManifest }
  | { kind: 'required'; manifest: UpdateManifest };

const TAG = /^(guest|listener|admin)-v(\d{1,4})\.(\d{1,2})\.(\d{1,2})(?:-beta\.(\d{1,2}))?$/;

/** Android rejects versionCode above this. */
export const MAX_ANDROID_VERSION_CODE = 2_100_000_000;

export function versionCodeFor(major: number, minor: number, patch: number, beta: number | null): number {
  if (![major, minor, patch].every((n) => Number.isInteger(n) && n >= 0)) throw new Error('Version numbers must be whole numbers.');
  if (minor > 99 || patch > 99) throw new Error('Minor and patch must be 0-99.');
  if (beta !== null && (!Number.isInteger(beta) || beta < 1 || beta > 98)) throw new Error('Beta number must be 1-98.');
  const code = major * 1_000_000 + minor * 10_000 + patch * 100 + (beta === null ? 99 : beta);
  if (code < 1 || code > MAX_ANDROID_VERSION_CODE) throw new Error('versionCode is outside the Android range.');
  return code;
}

/** Parses a release tag. Throws with a plain message when the tag is not a release tag. */
export function parseReleaseTag(tag: string): ReleaseVersion {
  const m = TAG.exec(tag.trim().replace(/^refs\/tags\//, ''));
  if (!m) throw new Error(`"${tag}" is not a release tag. Use guest-v1.2.3, guest-v1.2.3-beta.1, listener-v1.2.3, listener-v1.2.3-beta.1 or admin-v1.2.3.`);
  const [, app, ma, mi, pa, b] = m;
  const major = Number(ma);
  const minor = Number(mi);
  const patch = Number(pa);
  const beta = b === undefined ? null : Number(b);
  return {
    app: app as ReleaseApp,
    channel: beta === null ? 'production' : 'beta',
    version: beta === null ? `${major}.${minor}.${patch}` : `${major}.${minor}.${patch}-beta.${beta}`,
    versionCode: versionCodeFor(major, minor, patch, beta),
    major, minor, patch, beta,
  };
}

/** Checks a downloaded `latest.json`. Returns null for anything malformed, so a bad file never blocks the app. */
export function readUpdateManifest(value: unknown, expected: { app: ReleaseApp; channel: ReleaseChannel }): UpdateManifest | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const int = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0;
  if (v.app !== expected.app || v.channel !== expected.channel) return null;
  if (typeof v.version !== 'string' || !int(v.versionCode) || !int(v.minSupportedVersionCode)) return null;
  if (typeof v.apkUrl !== 'string' || !/^https:\/\//.test(v.apkUrl)) return null;
  if (typeof v.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(v.sha256)) return null;
  return {
    app: expected.app,
    channel: expected.channel,
    version: v.version,
    versionCode: v.versionCode as number,
    minSupportedVersionCode: v.minSupportedVersionCode as number,
    apkUrl: v.apkUrl,
    sha256: v.sha256,
    sizeBytes: int(v.sizeBytes) ? (v.sizeBytes as number) : 0,
    releasedAt: typeof v.releasedAt === 'string' ? v.releasedAt : '',
    notes: typeof v.notes === 'string' ? v.notes : '',
  };
}

/** Compares the installed build with the published manifest. */
export function updateStatus(installedVersionCode: number, manifest: UpdateManifest | null): UpdateStatus {
  if (!manifest || !Number.isInteger(installedVersionCode) || installedVersionCode <= 0) return { kind: 'none' };
  if (manifest.versionCode <= installedVersionCode) return { kind: 'none' };
  if (installedVersionCode < manifest.minSupportedVersionCode) return { kind: 'required', manifest };
  return { kind: 'optional', manifest };
}

/** Public path of the manifest under the download base URL, e.g. `<base>/guest/beta/latest.json`. */
export function updateManifestPath(app: ReleaseApp, channel: ReleaseChannel): string {
  return `${app}/${channel}/latest.json`;
}
