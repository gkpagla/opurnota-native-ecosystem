/**
 * Applies release settings on top of an app's app.json (used by apps/<app>/app.config.js).
 *
 * Build-time environment (set by .github/workflows/android-release.yml):
 *   APP_CHANNEL        dev (default) | beta | production
 *   APP_VERSION        e.g. 1.4.2 or 1.4.2-beta.3 (default: app.json version)
 *   APP_VERSION_CODE   Android versionCode (default: app.json versionCode)
 *   OTA_UPDATES_URL    Our own OTA server (Cloudflare Worker, services/ota-server), e.g.
 *                      https://opurnota-ota.<account>.workers.dev. When set, OTA (expo-updates) is
 *                      turned on for beta/production. Updates must be signed with the key whose
 *                      certificate is scripts/ota/code-signing-certificate.pem, or the app ignores them.
 *
 * Beta builds get their own package id (".beta") and name, so testers can keep the
 * production app installed next to the beta, and a beta can never overwrite it.
 */
const CHANNELS = ['dev', 'beta', 'production'];

module.exports = function withRelease(config) {
  const channel = process.env.APP_CHANNEL || 'dev';
  if (!CHANNELS.includes(channel)) throw new Error(`APP_CHANNEL must be one of ${CHANNELS.join(', ')}`);

  const version = process.env.APP_VERSION || config.version;
  const versionCode = process.env.APP_VERSION_CODE ? Number(process.env.APP_VERSION_CODE) : config.android.versionCode;
  if (!Number.isInteger(versionCode) || versionCode < 1) throw new Error('APP_VERSION_CODE must be a positive whole number.');

  const beta = channel === 'beta';
  const otaUrl = (process.env.OTA_UPDATES_URL || '').replace(/\/+$/, '');
  if (otaUrl && !/^https:\/\//.test(otaUrl)) throw new Error('OTA_UPDATES_URL must start with https://');
  const otaOn = Boolean(otaUrl) && channel !== 'dev';
  // "opurnota-guest" -> "guest": the server keeps each app's updates apart.
  const otaApp = String(config.slug || '').replace(/^opurnota-/, '');

  return {
    ...config,
    name: beta ? `${config.name} বেটা` : config.name,
    version,
    scheme: beta ? `${config.scheme}-beta` : config.scheme,
    // OTA updates only reach installs with the same app version; a new APK is needed for native changes.
    // Fixed string (= app version) so the server and the publish workflow use the same value.
    runtimeVersion: version,
    updates: otaOn
      ? {
          enabled: true,
          url: `${otaUrl}/manifest/${otaApp}`,
          checkAutomatically: 'ON_LOAD',
          fallbackToCacheTimeout: 0,
          requestHeaders: { 'expo-channel-name': channel },
          // Only updates signed by our OTA key are accepted (rejects anything else, even from our server).
          codeSigningCertificate: '../../scripts/ota/code-signing-certificate.pem',
          codeSigningMetadata: { keyid: 'main', alg: 'rsa-v1_5-sha256' },
        }
      : { enabled: false },
    android: {
      ...config.android,
      package: beta ? `${config.android.package}.beta` : config.android.package,
      versionCode,
    },
    extra: {
      ...config.extra,
      releaseChannel: channel,
    },
    plugins: [...(config.plugins || []), 'expo-updates'],
  };
};
