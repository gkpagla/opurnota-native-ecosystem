/**
 * Applies release settings on top of an app's app.json (used by apps/<app>/app.config.js).
 *
 * Build-time environment (set by .github/workflows/android-release.yml):
 *   APP_CHANNEL        dev (default) | beta | production
 *   APP_VERSION        e.g. 1.4.2 or 1.4.2-beta.3 (default: app.json version)
 *   APP_VERSION_CODE   Android versionCode (default: app.json versionCode)
 *   EAS_PROJECT_ID     Expo project id. When set, OTA (expo-updates) is turned on for this channel.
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
  const projectId = process.env.EAS_PROJECT_ID || '';
  const otaOn = Boolean(projectId) && channel !== 'dev';

  return {
    ...config,
    name: beta ? `${config.name} বেটা` : config.name,
    version,
    scheme: beta ? `${config.scheme}-beta` : config.scheme,
    // OTA updates only reach installs with the same app version; a new APK is needed for native changes.
    runtimeVersion: { policy: 'appVersion' },
    updates: otaOn
      ? {
          enabled: true,
          url: `https://u.expo.dev/${projectId}`,
          checkAutomatically: 'ON_LOAD',
          fallbackToCacheTimeout: 0,
          requestHeaders: { 'expo-channel-name': channel },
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
      ...(projectId ? { eas: { projectId } } : {}),
    },
    plugins: [...(config.plugins || []), 'expo-updates'],
  };
};
