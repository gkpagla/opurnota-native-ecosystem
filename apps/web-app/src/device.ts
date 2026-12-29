import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Website only. Sends a browser ID and a device fingerprint to the server so "one free minute per phone per day"
 * can be kept (see live-sql/76_web_visitor.sql). Nothing personal: a random ID and a hash of the phone model, screen and browser.
 * A missing server function is ignored (old behaviour).
 */
const KEY = 'opurnota:bid';

function readCookie(): string | null {
  const m = document.cookie.match(/(?:^|; )obid=([^;]+)/);
  return m?.[1] ?? null;
}

/** Same random ID kept in localStorage AND a one-year cookie: clearing only one of them does not lose it. */
export function browserId(): string {
  let id: string | null = null;
  try { id = window.localStorage.getItem(KEY); } catch { /* private mode */ }
  id = id ?? readCookie();
  if (!id || !/^[0-9a-f-]{20,64}$/i.test(id)) id = crypto.randomUUID();
  try { window.localStorage.setItem(KEY, id); } catch { /* ignore */ }
  try { document.cookie = `obid=${id}; max-age=31536000; path=/; SameSite=Lax; Secure`; } catch { /* ignore */ }
  return id;
}

async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function deviceFingerprint(): Promise<string> {
  const n = navigator as Navigator & { deviceMemory?: number };
  const parts = [
    n.userAgent, n.platform, n.language, n.hardwareConcurrency, n.deviceMemory, n.maxTouchPoints,
    screen.width, screen.height, screen.colorDepth, window.devicePixelRatio,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  ];
  return sha256(parts.join('|'));
}

const done = new Set<string>();

/** Once per user per day per page load. Never throws. */
export async function registerWebDevice(supabase: SupabaseClient, userId: string): Promise<void> {
  const key = `${userId}:${new Date().toISOString().slice(0, 13)}`;
  if (done.has(key)) return;
  done.add(key);
  try {
    await supabase.rpc('web_visitor_register_device', { p_browser: browserId(), p_fp: await deviceFingerprint() });
  } catch { /* ignore */ }
}

/** Crawlers and link-preview bots must never create visitor accounts. */
export function looksLikeBot(): boolean {
  const ua = navigator.userAgent || '';
  return navigator.webdriver === true || /bot|crawl|spider|slurp|facebookexternalhit|facebot|preview|headless|lighthouse|pingdom/i.test(ua);
}

/** Facebook / Instagram / Messenger in-app browsers often cannot give microphone or camera access. */
export function inAppBrowser(): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\//i.test(navigator.userAgent || '');
}
