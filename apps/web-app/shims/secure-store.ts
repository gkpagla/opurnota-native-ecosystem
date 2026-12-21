// Browser storage in place of the Android Keystore. Holds only the Supabase session, as on the live website.
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 0;
export type SecureStoreOptions = Record<string, unknown>;
const ns = (key: string) => `opurnota.web.${key}`;
export async function getItemAsync(key: string): Promise<string | null> {
  try { return window.localStorage.getItem(ns(key)); } catch { return null; }
}
export async function setItemAsync(key: string, value: string): Promise<void> {
  try { window.localStorage.setItem(ns(key), value); } catch { /* storage blocked */ }
}
export async function deleteItemAsync(key: string): Promise<void> {
  try { window.localStorage.removeItem(ns(key)); } catch { /* storage blocked */ }
}
export const canUseBiometricAuthentication = () => false;
