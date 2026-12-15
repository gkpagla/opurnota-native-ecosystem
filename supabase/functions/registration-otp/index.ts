// Supabase Edge Function: sends the registration OTP by SMS. SANDBOX until GK approves production.
//
// SMS keys are NOT environment variables: Admin enters them in the admin panel (SMS OTP page). They
// are kept in Supabase Vault and only this function (service role) can read them, through
// public.account_guard_sms_config_service(). OTP works only when Admin has switched it ON and a
// test SMS with the saved keys succeeded. The database (account_guard.otp_issue) does all checks:
// switch, phone format, already registered, resend cooldown and daily limits.
//
// Actions (POST JSON):
//   { identity, role, device_hash }          registration code (caller not signed in)
//   { action: 'test', to }                   admin test SMS (caller's JWT needs settings.manage);
//                                            records the result, which unlocks the OTP switch.
//
// Optional secret: OTP_SANDBOX_ECHO = 'true' only on a disposable sandbox project (returns the code
// in the response). NEVER set it on production.
// Built in: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY.
// Deploy with --no-verify-jwt (registering users are not signed in; the test action checks the JWT itself).

type Body = { action?: string; identity?: string; role?: string; device_hash?: string; to?: string };
type Issued = { challenge_id: string; code: string; expires_at: string };
type SmsConfig = {
  provider: 'ssl_wireless' | 'bulksmsbd' | 'twilio';
  sender: string;
  keys: { api_token?: string; api_key?: string; account_sid?: string; auth_token?: string };
};

const ERRORS = new Set(['otp_disabled', 'invalid_phone', 'international_disabled', 'already_registered', 'otp_cooldown', 'otp_daily_limit', 'otp_busy']);
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: cors });

const url = () => Deno.env.get('SUPABASE_URL')!;
/** Live website project. The sandbox code echo is refused there. */
const LIVE_PROJECT_REF = 'vjtiidrjhlscirhwcufa';
const serviceKey = () => Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

async function rpc(name: string, args: unknown, auth = serviceKey(), apikey = serviceKey()) {
  return fetch(`${url()}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey, Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
}

/** `01…` / `00…` identity -> E.164 with `+`. */
function e164(identity: string) {
  return identity.startsWith('00') ? `+${identity.slice(2)}` : `+880${identity.slice(1)}`;
}

/** Sends one SMS. Returns true only when the provider accepted it. */
async function sendSms(config: SmsConfig, toE164: string, text: string): Promise<boolean> {
  const digits = toE164.replace(/\D/g, '');
  if (config.provider === 'ssl_wireless') {
    // SSL Wireless ISMS Plus API v3: https://ismsplus.sslwireless.com/api-documentation
    const res = await fetch('https://smsplus.sslwireless.com/api/v3/send-sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ api_token: config.keys.api_token, sid: config.sender, msisdn: digits, sms: text,
        csms_id: crypto.randomUUID().replace(/-/g, '').slice(0, 20) }),
    });
    const json = await res.json().catch(() => ({})) as { status?: string };
    return res.ok && json.status === 'SUCCESS';
  }
  if (config.provider === 'bulksmsbd') {
    // BulkSMSBD HTTP API: response_code 202 = submitted.
    const res = await fetch('https://bulksmsbd.net/api/smsapi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ api_key: config.keys.api_key ?? '', type: 'text', number: digits, senderid: config.sender, message: text }),
    });
    const json = await res.json().catch(() => ({})) as { response_code?: number };
    return res.ok && Number(json.response_code) === 202;
  }
  if (config.provider === 'twilio') {
    const sid = config.keys.account_sid ?? '';
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${btoa(`${sid}:${config.keys.auth_token ?? ''}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: toE164, From: config.sender, Body: text }),
    });
    return res.ok;
  }
  return false;
}

async function loadConfig(): Promise<SmsConfig | null> {
  const res = await rpc('account_guard_sms_config_service', {});
  if (!res.ok) return null;
  return await res.json() as SmsConfig | null;
}

async function adminTest(req: Request, body: Body) {
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!jwt || !anon) return reply(401, { error: 'not_signed_in' });
  const perms = await rpc('admin_permissions', {}, jwt, anon);
  const list = perms.ok ? await perms.json() as string[] : [];
  if (!Array.isArray(list) || !list.includes('settings.manage')) return reply(403, { error: 'forbidden' });

  const to = String(body.to ?? '').replace(/[^\d+]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(to)) return reply(400, { error: 'invalid_phone' });
  const config = await loadConfig();
  if (!config) return reply(400, { error: 'sms_not_configured' });
  let ok = false;
  try {
    ok = await sendSms(config, to, 'অপূর্নতা: SMS OTP টেস্ট সফল।');
  } catch {
    ok = false;
  }
  await rpc('account_guard_sms_test_result_service', { p_ok: ok });
  return reply(ok ? 200 : 502, ok ? { ok: true } : { error: 'sms_failed' });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  let body: Body;
  try { body = await req.json(); } catch { return reply(400, { error: 'bad_request' }); }
  if (body.action === 'test') return adminTest(req, body);

  const identity = String(body.identity ?? '');
  const role = body.role === 'b' ? 'b' : 'a';
  const device = /^[0-9a-f]{64}$/.test(body.device_hash ?? '') ? body.device_hash! : null;
  if (!/^(01\d{9}|00[1-9]\d{6,14})$/.test(identity)) return reply(400, { error: 'invalid_phone' });

  const res = await rpc('account_guard_otp_issue_service', { p_identity: identity, p_role: role, p_device_hash: device });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { message?: string };
    const code = ERRORS.has(err.message ?? '') ? err.message! : 'otp_failed';
    return reply(code === 'otp_failed' ? 500 : 400, { error: code });
  }
  const [issued] = await res.json() as Issued[];
  if (!issued) return reply(500, { error: 'otp_failed' });

  const config = await loadConfig();
  let sent = false;
  try {
    sent = !!config && await sendSms(config, e164(identity), `অপূর্নতা রেজিস্ট্রেশন কোড: ${issued.code}। কাউকে এই কোড দেবেন না।`);
  } catch {
    sent = false;
  }
  if (!sent) return reply(502, { error: 'sms_failed' });
  // Never echo on the live project, even if the secret was set there by mistake (security review 2026-12-15).
  const echo = Deno.env.get('OTP_SANDBOX_ECHO') === 'true' && !url().includes(LIVE_PROJECT_REF);
  return reply(200, { challenge_id: issued.challenge_id, expires_at: issued.expires_at, ...(echo ? { sandbox_code: issued.code } : {}) });
});
