/**
 * Website only. One page open = one visit row (created by the web_visitor_config call the page already makes on open, live-sql/83).
 * The page reports ONCE when the person hides or leaves it (never on a timer): seconds on the page, the fixed words of what was tapped, the step they were at.
 * If the browser kills the page without any event (Facebook browsers sometimes do), nothing arrives and the admin page shows "not known".
 * No typed text, no names, no phone numbers: only the fixed words below.
 */
export type VisitStep = 'audio' | 'video' | 'mic_ok' | 'mic_fail' | 'connected' | 'call_end' | 'register' | 'login';
export type VisitLast = 'landing' | 'mic' | 'call' | 'after_call' | 'register' | 'login';

let visit: string | null = null;
let url = '';
let key = '';
let started = 0;
let steps: VisitStep[] = [];
let last: VisitLast = 'landing';
let dirty = false;
let listening = false;

export function visitId(): string | null { return visit; }

export function visitBegin(id: string | null, supabaseUrl: string, anonKey: string): void {
  if (!id || visit) return;
  visit = id; url = supabaseUrl.replace(/\/+$/, ''); key = anonKey; started = Date.now();
  // The first report is sent at once when the person hides the page; nothing else is sent unless something changed.
  dirty = true;
  if (listening) return;
  listening = true;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') visitFlush(); });
  window.addEventListener('pagehide', () => visitFlush());
}

export function visitStep(step: VisitStep, now?: VisitLast): void {
  if (!visit) return;
  if (steps.length < 20) steps.push(step);
  if (now) last = now;
  dirty = true;
}

/** Sends what changed since the last report (keepalive so it survives the page closing). Never throws. */
export function visitFlush(): void {
  if (!visit || !dirty) return;
  dirty = false;
  try {
    void fetch(`${url}/rest/v1/rpc/web_visitor_visit`, {
      method: 'POST', keepalive: true,
      headers: { 'content-type': 'application/json', apikey: key },
      body: JSON.stringify({ p_id: visit, p_seconds: Math.round((Date.now() - started) / 1000), p_steps: steps, p_last: last }),
    }).catch(() => undefined);
  } catch { /* diagnostics only */ }
}
