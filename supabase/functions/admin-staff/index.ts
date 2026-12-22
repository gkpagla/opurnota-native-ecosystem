// Edge Function: Owner creates admin accounts, resets admin passwords, disables/enables admin sign-in.
// Needs the service role (built in: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY).
// The caller's JWT must carry the staff.manage permission (Owner only), checked by the database.
// Passwords are never logged or stored by this function. Deploy with JWT verification ON.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: cors });
const env = (k: string) => Deno.env.get(k)!;
const service = { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type': 'application/json' };

async function callerIsOwner(auth: string): Promise<string | null> {
  const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/admin_permissions`, {
    method: 'POST', headers: { apikey: env('SUPABASE_ANON_KEY'), Authorization: auth, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (!res.ok) return null;
  const perms = (await res.json()) as string[];
  if (!Array.isArray(perms) || !perms.includes('staff.manage')) return null;
  const me = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: env('SUPABASE_ANON_KEY'), Authorization: auth } });
  return me.ok ? ((await me.json()).id as string) : null;
}
const gotrue = (path: string, method: string, body?: unknown) =>
  fetch(`${env('SUPABASE_URL')}/auth/v1/admin/${path}`, { method, headers: service, body: body ? JSON.stringify(body) : undefined });
const rest = (path: string, method: string, body?: unknown, prefer = 'return=minimal') =>
  fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, { method, headers: { ...service, Prefer: prefer }, body: body ? JSON.stringify(body) : undefined });

async function isAdminProfile(id: string) {
  const r = await rest(`profiles?id=eq.${encodeURIComponent(id)}&role=eq.admin&select=id`, 'GET');
  return r.ok && ((await r.json()) as unknown[]).length > 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'method' });
  const auth = req.headers.get('Authorization') ?? '';
  const actor = await callerIsOwner(auth);
  if (!actor) return reply(403, { error: 'owner_only' });
  let b: { action?: string; email?: string; password?: string; nickname?: string; user_id?: string; disabled?: boolean; reset_mfa?: boolean };
  try { b = await req.json(); } catch { return reply(400, { error: 'bad_json' }); }
  const strong = (p?: string) => typeof p === 'string' && p.length >= 10 && p.length <= 72;

  if (b.action === 'create') {
    const email = (b.email ?? '').trim().toLowerCase();
    const nickname = (b.nickname ?? '').trim().slice(0, 40);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !nickname || !strong(b.password)) return reply(400, { error: 'invalid_input' });
    // No role in the signup metadata: the signup trigger makes an ordinary profile, which we promote LAST.
    const res = await gotrue('users', 'POST', { email, password: b.password, email_confirm: true, user_metadata: { nickname } });
    if (!res.ok) return reply(400, { error: 'create_failed' });
    const u = await res.json();
    const undo = async () => {
      await rest(`profiles?id=eq.${u.id}`, 'DELETE');
      await gotrue(`users/${u.id}`, 'DELETE');
    };
    try {
      // 1. no-access row first, 2. only then the admin role (so there is never an admin with full default access)
      const seed = await rest('rpc/admin_staff_seed_noaccess', 'POST', { p_user: u.id, p_actor: actor });
      if (!seed.ok) throw new Error('seed');
      const promote = await rest(`profiles?id=eq.${u.id}`, 'PATCH', { role: 'admin', nickname });
      if (!promote.ok || !(await isAdminProfile(u.id))) throw new Error('promote');
    } catch {
      await undo();
      return reply(500, { error: 'create_rolled_back' });
    }
    return reply(200, { ok: true, user_id: u.id });
  }
  if (!b.user_id || b.user_id === actor || !(await isAdminProfile(b.user_id))) return reply(400, { error: 'invalid_target' });
  if (b.action === 'reset_password') {
    if (!strong(b.password)) return reply(400, { error: 'weak_password' });
    const r = await gotrue(`users/${b.user_id}`, 'PUT', { password: b.password });
    if (!r.ok) return reply(400, { error: 'reset_failed' });
    // end every old session; optionally remove 2FA so a new phone can enrol
    const k = await rest('rpc/admin_staff_security_reset', 'POST', { p_user: b.user_id, p_actor: actor, p_reset_mfa: b.reset_mfa === true });
    return k.ok ? reply(200, { ok: true }) : reply(500, { error: 'password_changed_sessions_not_ended' });
  }
  if (b.action === 'ban') {
    // sign-in off/on at the auth level; the database flag (admin_set_staff_disabled) already blocks access instantly
    const r = await gotrue(`users/${b.user_id}`, 'PUT', { ban_duration: b.disabled ? '876000h' : 'none' });
    return r.ok ? reply(200, { ok: true }) : reply(500, { error: 'ban_failed' });
  }
  return reply(400, { error: 'unknown_action' });
});
