// Supabase Edge Function: receives bKash/Nagad/Rocket SMS from the Opurnota SMS phone app.
// Body: { action:'ping' } or { action:'sms', items:[{ from, body, at }] } (at = SMS time in ms). Header: x-device-token.
// The phone sends RAW text; all parsing is here (parse.ts, tested against real samples), so a format fix needs no new APK.
// Anything that does not parse is ignored and never credits. Built-in secrets only: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { parseSms, parseNagadNotif, NAGAD_PKG } from './parse.ts';

const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const token = req.headers.get('x-device-token') ?? '';
  if (token.length < 20) return json({ error: 'auth' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({})) as { items?: { from?: string; body?: string; at?: number }[]; info?: { v?: string; problems?: string } };
  const th = await hex(token);
  const cfgRes = await db.rpc('pay_auto_config', { p_token_hash: th });
  if (cfgRes.error) return json({ error: cfgRes.error.message.includes('bad device') ? 'auth' : 'server' }, cfgRes.error.message.includes('bad device') ? 401 : 500);
  const cfg = cfgRes.data as { apps: { pkg: string; method: string }[]; nagad_credit: boolean };
  if (body.info) await db.rpc('pay_auto_device_info', { p_token_hash: th, p_version: String(body.info.v ?? ''), p_problems: String(body.info.problems ?? '') });
  const items: unknown[] = []; const raws: unknown[] = [];
  const OTP = /otp|\bpin\b|পিন|ওটিপি|verification|ভেরিফিকেশন|password|পাসওয়ার্ড|one.?time/i;
  for (const m of (body.items ?? []).slice(0, 50)) {
    const from = String(m.from ?? '').slice(0, 40); const text = String(m.body ?? '').slice(0, 800);
    const app = cfg.apps.find((a) => a.pkg === from);
    if (app) {     // app notification (title + text sent by the phone app). Only the apps on the server list; OTP/PIN texts are dropped.
      if (OTP.test(text)) continue;
      const q = from === NAGAD_PKG && cfg.nagad_credit ? parseNagadNotif(from, text) : null;
      if (!q) raws.push({ pkg: from, body: text, time: new Date(Number(m.at) || Date.now()).toISOString() });   // no format yet: keep the raw text only, never credit
      if (q) items.push({ type: 'notif', method: 'nagad', paisa: q.paisa, from_number: q.number, raw: text, time: new Date(Number(m.at) || Date.now()).toISOString() });
      continue;
    }
    const p = parseSms(from, text);
    if (!p) { if (!OTP.test(text)) raws.push({ pkg: 'sms:' + from, body: text, time: new Date(Number(m.at) || Date.now()).toISOString() }); continue; }   // unknown format: keep raw text (not OTP) so the format can be added later; never credits
    const deviceTime = new Date(Number(m.at) || Date.now()).toISOString();
    if (p.kind === 'payment' && p.trx && p.paisa) {
      items.push({ type: 'pay', method: p.method, trx: p.trx, paisa: p.paisa, balance: p.balance != null ? String(p.balance) : '', sender_no: p.sender ?? '', sender_tail: p.tail ?? '', from, raw: text, time: new Date(p.timeMs ?? (Number(m.at) || Date.now())).toISOString() });
    } else if (p.kind === 'balance' && p.balance != null) {
      items.push({ type: 'bal', method: p.method, balance: String(p.balance), time: deviceTime });
    }
  }
  if (raws.length) await db.rpc('pay_auto_store_raw', { p_token_hash: th, p_items: raws });
  const { data, error } = await db.rpc('pay_auto_ingest', { p_token_hash: th, p_items: items });
  if (error) return json({ error: error.message.includes('bad device') ? 'auth' : 'server' }, error.message.includes('bad device') ? 401 : 500);
  return json({ ok: true, parsed: items.length, apps: cfg.apps.map((a) => a.pkg), latest: (cfgRes.data as { latest?: string }).latest, url: (cfgRes.data as { url?: string }).url, ...(data as object) });
});
