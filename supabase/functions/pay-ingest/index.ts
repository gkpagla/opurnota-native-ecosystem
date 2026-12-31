// Supabase Edge Function: receives bKash/Nagad/Rocket SMS from the Opurnota SMS phone app.
// Body: { action:'ping' } or { action:'sms', items:[{ from, body, at }] } (at = SMS time in ms). Header: x-device-token.
// The phone sends RAW text; parsing happens here with replaceable formats (pay_auto.settings key 'formats'),
// so SMS format fixes never need a new APK. Anything that does not parse is ignored and never credits.
// Built-in secrets only: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type Fmt = { sender: string; amount: string; trx: string; balance?: string };
// DEFAULTS: placeholders until GK's real SMS samples are checked. Update via settings 'formats' (no deploy needed).
const DEFAULTS: Record<string, Fmt> = {
  bkash: { sender: '^bkash$', amount: 'received\\s+Tk\\s*([\\d,]+(?:\\.\\d+)?)', trx: 'TrxID\\s*([A-Z0-9]{6,20})', balance: 'Balance\\s+Tk\\s*([\\d,]+(?:\\.\\d+)?)' },
  nagad: { sender: '^nagad$', amount: 'Amount:?\\s*Tk\\s*([\\d,]+(?:\\.\\d+)?)', trx: 'Tx[nr]?ID:?\\s*([A-Z0-9]{6,20})', balance: 'Balance:?\\s*Tk\\s*([\\d,]+(?:\\.\\d+)?)' },
  rocket: { sender: '^(16216|rocket)$', amount: 'Tk\\s*([\\d,]+(?:\\.\\d+)?)\\s+received', trx: 'Tx[nr]?ID:?\\s*([A-Z0-9]{6,20})', balance: 'Balance:?\\s*Tk\\s*([\\d,]+(?:\\.\\d+)?)' },
};
const toPaisa = (s: string) => Math.round(parseFloat(s.replace(/,/g, '')) * 100);
const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const token = req.headers.get('x-device-token') ?? '';
  if (token.length < 20) return json({ error: 'auth' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({})) as { action?: string; items?: { from?: string; body?: string; at?: number }[] };
  const hash = await hex(token);
  let formats = DEFAULTS;
  try {
    const { data } = await db.schema('pay_auto').from('settings').select('value').eq('key', 'formats').maybeSingle();
    if (data?.value) formats = data.value as Record<string, Fmt>;
  } catch { /* use defaults */ }
  const items: unknown[] = [];
  for (const m of (body.items ?? []).slice(0, 50)) {
    const from = String(m.from ?? '').trim(); const text = String(m.body ?? '').slice(0, 800);
    for (const [method, f] of Object.entries(formats)) {
      if (!new RegExp(f.sender, 'i').test(from)) continue;
      const a = text.match(new RegExp(f.amount, 'i')); const t = text.match(new RegExp(f.trx, 'i'));
      if (!a || !t) continue;
      const bal = f.balance ? text.match(new RegExp(f.balance, 'i')) : null;
      items.push({ method, trx: t[1].toUpperCase(), paisa: toPaisa(a[1]), balance: bal ? String(toPaisa(bal[1])) : '', from, raw: text, time: new Date(Number(m.at) || Date.now()).toISOString() });
      break;
    }
  }
  const { data, error } = await db.schema('pay_auto').rpc('ingest', { p_token_hash: hash, p_items: items });
  if (error) return json({ error: error.message.includes('bad device') ? 'auth' : 'server' }, error.message.includes('bad device') ? 401 : 500);
  return json({ ok: true, parsed: items.length, ...(data as object) });
});
