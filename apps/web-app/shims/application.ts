// Stable per-browser id for the duplicate-account check (the APK uses the Android ID).
const KEY = 'opurnota.web.deviceId';
function id() {
  try {
    let v = window.localStorage.getItem(KEY);
    if (!v) { v = `web-${crypto.randomUUID()}`; window.localStorage.setItem(KEY, v); }
    return v;
  } catch { return 'web-unknown'; }
}
export const nativeBuildVersion: string | null = null;
export const nativeApplicationVersion: string | null = null;
export const getAndroidId = () => id();
export const getIosIdForVendorAsync = async () => id();
