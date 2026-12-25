interface Env {
  REC_BUCKET: R2Bucket; SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY: string;
  ADMIN_ORIGIN: string;
}
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

const cors = (env: Env, origin: string | null) => ({
  'Access-Control-Allow-Origin': origin === env.ADMIN_ORIGIN ? origin : 'null',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', Vary: 'Origin',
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

const recordingKey = (id: string, index: number) => 'rec/' + id + '/' + index + '.mp4';

async function sweep(env: Env) {
  const rows = (await rpc(env, 'call_rec_pending', {})) as Array<{ id: string; files: Array<{ key: string }> }>;
  for (const row of rows) {
    const keys = [0, 1].map(index => recordingKey(row.id, index));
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
      if (req.method === 'POST' && url.pathname === '/capture') {
        const { callId } = await req.json() as { callId?: string };
        if (!callId || !UUID.test(callId)) return json(env, req, { error: 'bad_request' }, 400);
        const id = await rpc(env, 'call_rec_capture', { p_call: callId }, jwt);
        return json(env, req, { id });
      }
      if (req.method === 'POST' && url.pathname === '/fail') {
        const { id, error } = await req.json() as { id?: string; error?: string };
        if (!id || !UUID.test(id)) return json(env, req, { error: 'bad_request' }, 400);
        await rpc(env, 'call_rec_fail', { p_id: id, p_error: String(error ?? '').slice(0, 120) }, jwt);
        return json(env, req, { ok: true });
      }
      if (req.method === 'PUT' && url.pathname === '/upload') {
        const id = url.searchParams.get('id') ?? '';
        const slot = url.searchParams.get('file');
        const size = Number(req.headers.get('Content-Length'));
        if (!UUID.test(id) || (slot !== '0' && slot !== '1') || !req.body ||
          !Number.isSafeInteger(size) || size <= 0 || size > 90 * 1024 * 1024) {
          return json(env, req, { error: 'bad_upload' }, 400);
        }
        if (!await rpc(env, 'call_rec_can_upload', { p_id: id, p_slot: Number(slot) }, jwt)) {
          return json(env, req, { error: 'forbidden' }, 403);
        }
        const key = recordingKey(id, Number(slot));
        await env.REC_BUCKET.put(key, req.body, {
          onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'video/mp4' },
        });
        const objects = await Promise.all([0, 1].map(index => env.REC_BUCKET.head(recordingKey(id, index))));
        if (objects.every(object => object !== null)) {
          await rpc(env, 'call_rec_mark', {
            p_id: id, p_status: 'uploaded',
            p_files: objects.map(object => ({ key: object!.key, size: object!.size })), p_error: null,
          });
        }
        return json(env, req, { ok: true });
      }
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
