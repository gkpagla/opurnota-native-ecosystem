// Supabase Edge Function: sends the registration OTP by SMS. SANDBOX until GK approves production.
// Only works when Admin has switched ON `auth.registration_otp_enabled` (default OFF).
// The database (account_guard.otp_issue) does all checks: switch, phone format, already registered,
// resend cooldown and daily limits. This function only delivers the code.
//
// Secrets (Supabase function secrets, never in git):
//   SMS_PROVIDER       'twilio' or 'sandbox' (sandbox sends nothing)
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM   when SMS_PROVIDER = twilio
//   OTP_SANDBOX_ECHO   'true' only on a disposable sandbox project: returns the code in the response
//                      so testers can sign up without an SMS. NEVER set this on production.
// Built in: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Deploy with --no-verify-jwt: callers are not signed in yet (they are registering).

type Body = { identity?: string; role?: string; device_hash?: string };
type Issued = { challenge_id: string; code: string; expires_at: string };

const ERRORS = new Set(['otp_disabled', 'invalid_phone', 'international_disabled', 'already_registered', 'otp_cooldown', 'otp_daily_limit']);
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: cors });

function e164(identity: string) {
  return identity.startsWith('00') ? `+${identity.slice(2)}` : `+880${identity.slice(1)}`;
}

async function sendSms(to: string, text: string) {
  const provider = Deno.env.get('SMS_PROVIDER') ?? 'sandbox';
  if (provider === 'sandbox') return;
  if (provider === 'twilio') {
    const sid = Deno.env.get('TWILIO_ACCOUNT_SID') ?? '';
    const token = Deno.env.get('TWILIO_AUTH_TOKEN') ?? '';
    const from = Deno.env.get('TWILIO_FROM') ?? '';
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: from, Body: text }),
    });
    if (!res.ok) throw new Error(`sms ${res.status}`);
    return;
  }
  throw new Error('sms provider not configured');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  let body: Body;
  try { body = await req.json(); } catch { return reply(400, { error: 'bad_request' }); }
  const identity = String(body.identity ?? '');
  const role = body.role === 'b' ? 'b' : 'a';
  const device = /^[0-9a-f]{64}$/.test(body.device_hash ?? '') ? body.device_hash! : null;
  if (!/^(01\d{9}|00[1-9]\d{6,14})$/.test(identity)) return reply(400, { error: 'invalid_phone' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const res = await fetch(`${url}/rest/v1/rpc/account_guard_otp_issue_service`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_identity: identity, p_role: role, p_device_hash: device }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { message?: string };
    const code = ERRORS.has(err.message ?? '') ? err.message! : 'otp_failed';
    return reply(code === 'otp_failed' ? 500 : 400, { error: code });
  }
  const [issued] = await res.json() as Issued[];
  if (!issued) return reply(500, { error: 'otp_failed' });

  try {
    await sendSms(e164(identity), `অপূর্নতা রেজিস্ট্রেশন কোড: ${issued.code}। কাউকে এই কোড দেবেন না।`);
  } catch {
    return reply(502, { error: 'sms_failed' });
  }
  const echo = Deno.env.get('OTP_SANDBOX_ECHO') === 'true';
  return reply(200, { challenge_id: issued.challenge_id, expires_at: issued.expires_at, ...(echo ? { sandbox_code: issued.code } : {}) });
});
