import { holdMedia, unlockAudio } from './call-media';
import type { SupabaseClient } from '@supabase/supabase-js';
import { visitId } from './visit';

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

/** Approximate area from the site's own worker (Cloudflare IP data). Started at the call tap so it never delays the call. */
let geoAsk: Promise<Record<string, string>> | null = null;
/** How far this phone's clock is ahead of (+) or behind (-) the server, in seconds. null = not measured. Diagnostics only. */
let skewSeconds: number | null = null;
export function clockSkew(): number | null { return skewSeconds; }
async function askWhere(): Promise<Record<string, string>> {
  const ctl = new AbortController();
  const stop = setTimeout(() => ctl.abort(), 6000);
  try {
    const before = Date.now();
    const r = await fetch('/where', { cache: 'no-store', signal: ctl.signal });
    if (!r.ok) return {};
    const j = (await r.json()) as Record<string, string | number | null>;
    if (typeof j.t === 'number') skewSeconds = Math.round(((before + Date.now()) / 2 - j.t) / 1000);
    const out: Record<string, string> = {};
    for (const k of ['country', 'region', 'city', 'net'] as const) if (j[k]) out[k] = String(j[k]).slice(0, 60);
    return out;
  } catch { return {}; } finally { clearTimeout(stop); }
}
/**
 * One answer is kept for the page, but an EMPTY answer (slow or failed request) is never kept: the next caller asks again, and this call tries twice.
 * Returns the area when it arrives.
 */
export function startGeo(): Promise<Record<string, string>> {
  if (geoAsk) return geoAsk;
  const p = (async () => {
    const first = await askWhere();
    if (Object.keys(first).length) return first;
    await new Promise((r) => setTimeout(r, 1500));
    return askWhere();
  })();
  geoAsk = p;
  void p.then((r) => { if (!Object.keys(r).length && geoAsk === p) geoAsk = null; });
  return p;
}

/** Readable details for the admin page (phone model, system, browser, screen). Nothing personal. Never throws. */
export async function deviceInfo(geoWaitMs = 300): Promise<Record<string, string | boolean>> {
  const ua = navigator.userAgent || '';
  const n = navigator as Navigator & { userAgentData?: { getHighEntropyValues?: (h: string[]) => Promise<{ model?: string; platformVersion?: string }> } };
  let model = '';
  let platformVersion = '';
  try {
    const h = await Promise.race([n.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion']), new Promise<undefined>((r) => setTimeout(r, 1500))]);
    model = (h?.model ?? '').trim();
    platformVersion = (h?.platformVersion ?? '').trim();
  } catch { /* not supported */ }
  const pick = (re: RegExp) => ua.match(re)?.[1] ?? '';
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS X/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : '';
  const osVersion = os === 'Android' ? (pick(/Android ([\d.]+)/) || platformVersion) : os === 'iOS' ? pick(/OS (\d+[_\d]*)/).replace(/_/g, '.') : os === 'Windows' ? platformVersion : '';
  if (!model && os === 'Android') { const m = pick(/Android [\d.]+; ([^;)]+?)(?: Build|\))/); if (m && m !== 'K') model = m; }
  if (!model && os === 'iOS') model = /iPad/i.test(ua) ? 'iPad' : 'iPhone';
  const [browser, browserVersion] = /Edg\/([\d.]+)/.test(ua) ? ['Edge', pick(/Edg\/([\d.]+)/)]
    : /OPR\/([\d.]+)/.test(ua) ? ['Opera', pick(/OPR\/([\d.]+)/)]
    : /SamsungBrowser\/([\d.]+)/.test(ua) ? ['Samsung Browser', pick(/SamsungBrowser\/([\d.]+)/)]
    : /FBAN\/EMA/.test(ua) ? ['Facebook Lite', pick(/FBAV\/([\d.]+)/)]
    : /MESSENGER|Orca-Android|FBAN\/Orca/i.test(ua) ? ['Messenger', pick(/FBAV\/([\d.]+)/)]
    : /FBAV\/([\d.]+)/.test(ua) ? ['Facebook app', pick(/FBAV\/([\d.]+)/)]
    : /Instagram ([\d.]+)/.test(ua) ? ['Instagram app', pick(/Instagram ([\d.]+)/)]
    : /Firefox\/([\d.]+)/.test(ua) ? ['Firefox', pick(/Firefox\/([\d.]+)/)]
    : /(?:Chrome|CriOS)\/([\d.]+)/.test(ua) ? ['Chrome', pick(/(?:Chrome|CriOS)\/([\d.]+)/)]
    : /Version\/([\d.]+).*Safari/.test(ua) ? ['Safari', pick(/Version\/([\d.]+)/)] : ['', ''];
  const info: Record<string, string | boolean> = { mobile: /Mobi|Android|iPhone|iPad/i.test(ua), screen: `${screen.width}x${screen.height}` };
  if (model) info.model = model;
  if (os) info.os = os;
  if (osVersion) info.os_version = osVersion;
  if (browser) info.browser = browser;
  if (browserVersion) info.browser_version = browserVersion.split('.').slice(0, 2).join('.');
  // The area was asked at the call tap (or is asked now); wait only a moment for it: a late answer is sent afterwards (registerWebDevice).
  Object.assign(info, await Promise.race([startGeo(), new Promise<Record<string, string>>((r) => setTimeout(() => r({}), geoWaitMs))]));
  return info;
}

/** Once per user per hour per page load. Never throws. Returns true when the server says this phone's free minute is already used today. */
export async function registerWebDevice(supabase: SupabaseClient, userId: string, extra?: { stuck: 'mic' }): Promise<boolean> {
  const key = `${userId}:${new Date().toISOString().slice(0, 13)}`;
  if (done.has(key)) return false;
  done.add(key);
  try {
    const base = { p_browser: browserId(), p_fp: await deviceFingerprint() };
    const info: Record<string, string | boolean> = { ...(await deviceInfo()), ...(extra ?? {}) };
    let res = await supabase.rpc('web_visitor_register_device', { ...base, p_info: info });
    // Server not updated yet (no p_info argument): the plain device check still runs.
    if (res.error && /p_info|could not find the function/i.test(res.error.message)) res = await supabase.rpc('web_visitor_register_device', base);
    // The area did not arrive in time: it never delays the call. Send it as soon as it comes (the server merges it into what it already has).
    if (!info.country && !info.city && !info.net) {
      void startGeo().then((geo) => {
        if (Object.keys(geo).length) void supabase.rpc('web_visitor_register_device', { ...base, p_info: { ...info, ...geo } }).then(() => undefined, () => undefined);
      });
    }
    return (res.data as { free_blocked?: boolean } | null)?.free_blocked === true;
  } catch { return false; }
}

/** What the browser knows about the permission right now: granted (no box will show), prompt (a box will show), denied (blocked) or unknown. */
export async function mediaState(media: 'audio' | 'video'): Promise<'granted' | 'prompt' | 'denied' | 'unknown'> {
  try {
    const names = media === 'video' ? ['microphone', 'camera'] : ['microphone'];
    const states = await Promise.all(names.map((n) => navigator.permissions.query({ name: n as PermissionName }).then((r) => r.state)));
    if (states.includes('denied')) return 'denied';
    return states.every((x) => x === 'granted') ? 'granted' : 'prompt';
  } catch { return 'unknown'; }
}

/**
 * Ask the browser for the microphone (and camera for video) INSIDE the tap, then release it. `onAsking` fires only when the browser really is showing
 * its Allow box: the answer is still pending after 0.6 s and the permission is not already granted. Result: ok / denied (blocked, dismissed or failed) / missing (no such feature).
 */
export async function askMedia(media: 'audio' | 'video', onAsking?: () => void): Promise<'ok' | 'denied' | 'missing'> {
  if (typeof navigator.mediaDevices?.getUserMedia !== 'function') return 'missing';
  unlockAudio();
  const state = mediaState(media);
  const timer = onAsking ? setTimeout(() => { void state.then((st) => { if (st !== 'granted') onAsking(); }); }, 600) : null;
  try {
    holdMedia(await navigator.mediaDevices.getUserMedia({ audio: true, video: media === 'video' }));
    return 'ok';
  } catch {
    if (media !== 'video') return 'denied';
    // Camera refused: the call can still run with sound only (same fallback the call code has).
    try { holdMedia(await navigator.mediaDevices.getUserMedia({ audio: true })); return 'ok'; } catch { return 'denied'; }
  } finally { if (timer) clearTimeout(timer); }
}

/** Device details that need no waiting (model, system, browser) so the tap itself can be recorded at once. */
export function basicInfo(): Record<string, string | boolean> {
  const ua = navigator.userAgent || '';
  const pick = (re: RegExp) => ua.match(re)?.[1] ?? '';
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS X/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : '';
  let model = '';
  if (os === 'Android') { const m = pick(/Android [\d.]+; ([^;)]+?)(?: Build|\))/); if (m && m !== 'K') model = m; }
  if (os === 'iOS') model = /iPad/i.test(ua) ? 'iPad' : 'iPhone';
  const browser = /FBAN\/EMA/.test(ua) ? 'Facebook Lite' : /MESSENGER|Orca-Android|FBAN\/Orca/i.test(ua) ? 'Messenger' : /FBAV\//.test(ua) ? 'Facebook app'
    : /Instagram/.test(ua) ? 'Instagram app' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Browser'
    : /Firefox\//.test(ua) ? 'Firefox' : /(?:Chrome|CriOS)\//.test(ua) ? 'Chrome' : /Version\/[\d.]+.*Safari/.test(ua) ? 'Safari' : '';
  const info: Record<string, string | boolean> = { mobile: /Mobi|Android|iPhone|iPad/i.test(ua), screen: `${screen.width}x${screen.height}` };
  if (model) info.model = model;
  if (os) info.os = os;
  if (browser) info.browser = browser;
  return info;
}

/**
 * Counts the call-button tap AT the tap, before any microphone answer (so a person who leaves without answering is still counted).
 * Returns the tap id (null when the server did not take it). Never throws; the call never waits for it beyond the single request.
 */
export async function recordTap(supabase: SupabaseClient, media: 'audio' | 'video'): Promise<string | null> {
  try {
    // The area (asked at page start) goes along when it is already there; the tap itself never waits long for it.
    const geo = await Promise.race([startGeo(), new Promise<Record<string, string>>((r) => setTimeout(() => r({}), 250))]);
    const { data, error } = await supabase.rpc('web_visitor_tap', { p_browser: browserId(), p_fp: await deviceFingerprint(), p_media: media, p_info: { ...basicInfo(), ...geo }, p_visit: visitId() });
    return error || typeof data !== 'string' ? null : data;
  } catch { return null; }
}

export type TapOutcome = 'call' | 'mic_denied_before' | 'mic_instant' | 'mic_blocked' | 'mic_timeout' | 'mic_missing' | 'error';

/** Adds how the tap ended (and the area, when known). Never throws. */
export async function finishTap(supabase: SupabaseClient, tapId: string | null, outcome: TapOutcome, ms: number): Promise<void> {
  if (!tapId) return;
  try {
    const geo = await Promise.race([startGeo(), new Promise<Record<string, string>>((r) => setTimeout(() => r({}), 400))]);
    await supabase.rpc('web_visitor_tap_done', { p_id: tapId, p_outcome: outcome, p_ms: Math.round(ms), p_info: Object.keys(geo).length ? geo : null });
  } catch { /* diagnostics only */ }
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
