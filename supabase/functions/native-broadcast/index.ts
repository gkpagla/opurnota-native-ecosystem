// Supabase Edge Function: sends one admin Broadcast to every installed app of one audience (FCM, free).
// Two callers: (1) the admin screen "send now" (Authorization = admin's own JWT, body {id}); the database
// re-checks admin + permission in admin_broadcast_claim. (2) the timer for scheduled ones (Bearer = NATIVE_PUSH_SECRET, body {}).
// Secrets (function secrets, never in git): NATIVE_PUSH_SECRET, FCM_SERVICE_ACCOUNT_JSON; built-in SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.

type ServiceAccount = { client_email: string; private_key: string; project_id: string };
type Row = { id: string; audience: 'guest' | 'listener'; title: string; body: string; image_url: string | null };

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

function b64url(bytes: Uint8Array | string) {
  const s = typeof bytes === 'string' ? btoa(bytes) : btoa(String.fromCharCode(...bytes));
  return s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function accessToken(sa: ServiceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${b64url(sig)}` }),
  });
  if (!res.ok) throw new Error('oauth ' + res.status);
  return (await res.json() as { access_token: string }).access_token;
}
function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function rpc(name: string, args: unknown, bearer: string, apikey: string) {
  const res = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey, Authorization: `Bearer ${bearer}` }, body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  return res.status === 204 ? null : await res.json();
}

async function send(row: Row) {
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const sa = JSON.parse(Deno.env.get('FCM_SERVICE_ACCOUNT_JSON') ?? '{}') as ServiceAccount;
  const bearer = await accessToken(sa);
  let sent = 0, failed = 0, after = '';
  const gone: string[] = [];
  for (;;) {
    const tokens = await rpc('native_broadcast_tokens', { p_app: row.audience, p_after: after, p_limit: 200 }, service, service) as string[];
    if (!tokens.length) break;
    after = tokens[tokens.length - 1];
    await Promise.all(tokens.map(async (token) => {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
        body: JSON.stringify({ message: { token,
          notification: { title: row.title, body: row.body, ...(row.image_url ? { image: row.image_url } : {}) },
          data: { type: 'broadcast', broadcast_id: row.id },
          android: { priority: 'NORMAL', ttl: '86400s', notification: { channel_id: 'opurnota_updates_v1' } } } }),
      });
      if (res.ok) { sent++; return; }
      failed++;
      if (res.status === 404 || /UNREGISTERED/.test(await res.text())) gone.push(token);
    }));
  }
  await rpc('native_broadcast_finish', { p_id: row.id, p_sent: sent, p_failed: failed, p_gone: gone }, service, service);
  return { sent, failed };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('Authorization') ?? '';
  const secret = Deno.env.get('NATIVE_PUSH_SECRET') ?? '';
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const body = await req.json().catch(() => ({})) as { id?: string };
  try {
    let row: Row | null;
    if (secret && sameSecret(auth, `Bearer ${secret}`)) {
      row = await rpc('native_broadcast_claim_due', {}, service, service) as Row | null;
    } else if (auth.startsWith('Bearer ') && typeof body.id === 'string') {
      row = await rpc('admin_broadcast_claim', { p_id: body.id }, auth.slice(7), Deno.env.get('SUPABASE_ANON_KEY') ?? '') as Row | null;
    } else return json({ error: 'forbidden' }, 403);
    if (!row) return json({ ok: true, sent: 0, note: 'nothing due' });
    return json({ ok: true, ...(await send(row)) });
  } catch (e) {
    return json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});
