// Pure helpers for the expo-updates protocol v1 (https://docs.expo.dev/technical-specs/expo-updates-1/).
// No Cloudflare APIs here, so `node --test services/ota-server/test` can check them.

export const APPS = ['guest', 'listener', 'admin'];
export const CHANNELS = ['beta', 'production'];
const RUNTIME_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/;
const ASSET_RE = /^[a-f0-9]{64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAssetKey(key) {
  return ASSET_RE.test(key);
}

/**
 * Reads the update request. Returns { app, channel, runtime, currentUpdateId } or { error }.
 * The app comes from the URL path, the channel from the header the APK was built with.
 */
export function parseManifestRequest(app, headers) {
  if (!APPS.includes(app)) return { error: 'unknown app' };
  const platform = headers.get('expo-platform');
  if (platform !== 'android') return { error: 'only android is served' };
  const channel = headers.get('expo-channel-name') || '';
  if (!CHANNELS.includes(channel)) return { error: 'missing or unknown expo-channel-name' };
  const runtime = headers.get('expo-runtime-version') || '';
  if (!RUNTIME_RE.test(runtime)) return { error: 'missing or invalid expo-runtime-version' };
  const current = headers.get('expo-current-update-id') || '';
  return { app, channel, runtime, currentUpdateId: UUID_RE.test(current) ? current.toLowerCase() : null };
}

/** R2 key of the pointer that says what a channel serves right now. */
export function pointerKey(app, channel, runtime) {
  return `channels/${app}/${channel}/${runtime}/current.json`;
}

/**
 * Validates the stored pointer written by scripts/ota/build-update.mjs:
 *   { kind: 'manifest' | 'directive', updateId?, body: '<exact signed JSON>', signature: 'sig=..., keyid=...' }
 */
export function readPointer(raw) {
  let p;
  try {
    p = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!p || (p.kind !== 'manifest' && p.kind !== 'directive')) return null;
  if (typeof p.body !== 'string' || typeof p.signature !== 'string' || !p.signature) return null;
  return p;
}

/**
 * Builds the multipart/mixed response body. The manifest/directive body is sent byte for byte as
 * signed at publish time, so the server never needs the private key.
 */
export function multipartBody(pointer, boundary) {
  const name = pointer.kind === 'manifest' ? 'manifest' : 'directive';
  const parts = [
    [
      `--${boundary}`,
      'content-type: application/json; charset=utf-8',
      `content-disposition: form-data; name="${name}"`,
      `expo-signature: ${pointer.signature}`,
      '',
      pointer.body,
    ].join('\r\n'),
  ];
  if (pointer.kind === 'manifest') {
    parts.push(
      [
        `--${boundary}`,
        'content-type: application/json',
        'content-disposition: form-data; name="extensions"',
        '',
        JSON.stringify({ assetRequestHeaders: {} }),
      ].join('\r\n'),
    );
  }
  return `${parts.join('\r\n')}\r\n--${boundary}--\r\n`;
}

/** Headers every protocol response must carry. */
export function protocolHeaders(extra = {}) {
  return {
    'expo-protocol-version': '1',
    'expo-sfv-version': '0',
    'cache-control': 'private, max-age=0',
    ...extra,
  };
}

/**
 * True when the phone already runs what the pointer serves, so a 204 (no update) is enough.
 * A rollBackToEmbedded directive is always sent: the phone decides by its commitTime.
 */
export function alreadyCurrent(pointer, currentUpdateId) {
  return pointer.kind === 'manifest' && !!currentUpdateId && pointer.updateId === currentUpdateId;
}
