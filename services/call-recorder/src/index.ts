interface Env {
  REC_BUCKET: R2Bucket; SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY: string;
  ADMIN_ORIGIN: string;
}
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

const cors = (env: Env, origin: string | null) => ({
  'Access-Control-Allow-Origin': origin === env.ADMIN_ORIGIN ? origin : 'null',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin',
});
const json = (env: Env, req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(env, req.headers.get('Origin')) } });

/** Supabase RPC as the caller (their JWT) or as service role. */
async function rpc(env: Env, name: string, args: object, jwt?: string) {
  const key = jwt ? env.SUPABASE_ANON_KEY : env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: { apikey: key, Authorization: `Bearer ${jwt ?? key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${name}:${r.status}`);
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

async function user(env: Env, jwt: string) {
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}` } });
  return r.ok;
}

async function sweep(env: Env) {
  const rows = (await rpc(env, 'call_rec_pending', {})) as Array<{ id: string; files: Array<{ key: string }> }>;
  for (const row of rows) {
    const keys = row.files.map(file => file.key);
    if (keys.length) await env.REC_BUCKET.delete(keys);
    await rpc(env, 'call_rec_mark', {
      p_id: row.id, p_status: 'deleted', p_files: [], p_error: null,
    });
  }
}

export default {
  async scheduled(_e: ScheduledController, env: Env) { await sweep(env); },
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req.headers.get('Origin')) });
    const jwt = req.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!jwt || !(await user(env, jwt))) return json(env, req, { error: 'auth' }, 401);
    const url = new URL(req.url);
    try {
      if (req.method === 'GET' && url.pathname === '/download') {
        const id = url.searchParams.get('id') ?? '';
        const n = Number(url.searchParams.get('file') ?? 0);
        if (!UUID.test(id)) return json(env, req, { error: 'bad_request' }, 400);
        const files = (await rpc(env, 'admin_call_recording_download', { p_id: id }, jwt)) as Array<{ key: string }>;
        const file = files[n];
        const obj = file ? await env.REC_BUCKET.get(file.key) : null;
        if (!obj) return json(env, req, { error: 'gone' }, 404);
        const ext = file.key.split('.').pop();
        return new Response(obj.body, { headers: { 'Content-Type': ext === 'm4a' ? 'audio/mp4' : 'video/mp4', 'Content-Disposition': `attachment; filename="call-${id}.${ext}"`, 'Cache-Control': 'no-store', ...cors(env, req.headers.get('Origin')) } });
      }
      return json(env, req, { error: 'not_found' }, 404);
    } catch (e) {
      return json(env, req, { error: 'failed', detail: String(e).slice(0, 200) }, 500);
    }
  },
};
