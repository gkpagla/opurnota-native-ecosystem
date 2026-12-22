// Supabase Edge Function: sends the incoming-session FCM data message to a listener's phones.
// Called only by the database trigger native_push.notify_offer (Bearer = NATIVE_PUSH_SECRET).
// Secrets (Supabase function secrets, never in git): NATIVE_PUSH_SECRET, FCM_SERVICE_ACCOUNT_JSON,
// plus the built-in SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
// Data-only, high priority, short TTL: the app's CallMessagingService rings like a phone call.

type Payload = { type: 'incoming_session' | 'admin_call' | 'session_closed' | 'chat_message' | 'admin_support' | 'admin_cash' | 'presence_ping'; title?: string; dispatch_id?: string; media?: string; expires_at_ms?: number; tokens: string[]; sender?: string; caller?: string; conversation_id?: string };
type ServiceAccount = { client_email: string; private_key: string; project_id: string };

let cached: { token: string; exp: number } | null = null;

function b64url(bytes: Uint8Array | string) {
  const s = typeof bytes === 'string' ? btoa(bytes) : btoa(String.fromCharCode(...bytes));
  return s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function accessToken(sa: ServiceAccount) {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.token;
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${b64url(sig)}` }),
  });
  if (!res.ok) throw new Error('oauth ' + res.status);
  const json = await res.json() as { access_token: string; expires_in: number };
  cached = { token: json.access_token, exp: now + json.expires_in };
  return cached.token;
}

function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('NATIVE_PUSH_SECRET') ?? '';
  const auth = req.headers.get('Authorization') ?? '';
  if (req.method !== 'POST' || !secret || !sameSecret(auth, `Bearer ${secret}`)) return new Response('forbidden', { status: 403 });

  const body = await req.json() as Payload;
  const presence = body.type === 'presence_ping';
  const isAdmin = body.type === 'admin_support' || body.type === 'admin_cash';
  const tokens = Array.isArray(body.tokens) ? body.tokens.filter((t) => typeof t === 'string').slice(0, presence || isAdmin ? 50 : 5) : [];
  if (!tokens.length || (!presence && body.type !== 'chat_message' && body.type !== 'admin_support' && body.type !== 'admin_cash' && !body.dispatch_id)) return new Response('ok');

  const sa = JSON.parse(Deno.env.get('FCM_SERVICE_ACCOUNT_JSON') ?? '{}') as ServiceAccount;
  const bearer = await accessToken(sa);
  const admin = body.type === 'admin_support' || body.type === 'admin_cash';
  const chat = body.type === 'chat_message' || admin;
  const ttlSeconds = Math.max(1, Math.min(60, Math.ceil((Number(body.expires_at_ms) - Date.now()) / 1000)));
  const gone: string[] = [];

  await Promise.all(tokens.map(async (token) => {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
      body: JSON.stringify({
        message: presence ? {
          token,
          data: { type: 'presence_ping' },
          android: { priority: 'HIGH', ttl: '60s', collapse_key: 'presence_ping' },
        } : chat ? {
          token,
          // Admin app: data-only so the native service runs even when the app is closed (chat head).
          ...(admin ? {} : { notification: { title: 'নতুন বার্তা', body: `${String(body.sender ?? 'কেউ').slice(0, 40)} আপনাকে বার্তা পাঠিয়েছেন` } }),
          data: admin
            ? { type: 'chat_message', admin: '1', conversation_id: String(body.conversation_id ?? ''), title: String(body.title ?? 'অপূর্নতা অ্যাডমিন').slice(0, 60), body: String(body.sender ?? '').slice(0, 60) }
            : { type: 'chat_message', conversation_id: String(body.conversation_id ?? '') },
          android: admin
            ? { priority: 'HIGH', ttl: '3600s' }
            : { priority: 'HIGH', ttl: '3600s', notification: { channel_id: 'opurnota_chat_v1', default_sound: true, default_vibrate_timings: true } },
        } : {
          token,
          data: { type: body.type, dispatch_id: String(body.dispatch_id), media: String(body.media ?? 'audio'), expires_at_ms: String(body.expires_at_ms), ...(body.caller ? { caller: String(body.caller).slice(0, 40) } : {}) },
          android: { priority: 'HIGH', ttl: `${body.type === 'incoming_session' || body.type === 'admin_call' ? ttlSeconds : 60}s` },
        },
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      console.error('FCM', res.status, text.slice(0, 300));
      // Do not delete tokens on INVALID_ARGUMENT: a malformed payload is not an uninstall.
      let error: { status?: string; details?: { errorCode?: string }[] } = {};
      try { error = JSON.parse(text).error ?? {}; } catch { /* retain token on unknown errors */ }
      if (error.status === 'NOT_FOUND' || error.details?.some((d) => d.errorCode === 'UNREGISTERED')) gone.push(token);
    } else console.log('FCM ok', body.type);
  }));

  if (gone.length) {
    const cleanup = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/native_push_forget_tokens`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''}`,
      },
      body: JSON.stringify({ p_tokens: gone }),
    });
    if (!cleanup.ok) return new Response('token cleanup failed', { status: 502 });
  }
  return new Response('ok');
});
