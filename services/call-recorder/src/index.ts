import { RtcRole, RtcTokenBuilder } from 'agora-token';

interface Env {
  REC_BUCKET: R2Bucket; SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY: string;
  AGORA_APP_ID: string; AGORA_APP_CERTIFICATE: string; AGORA_CUSTOMER_ID: string; AGORA_CUSTOMER_SECRET: string; AGORA_REGION: string;
  R2_ACCESS_KEY_ID: string; R2_SECRET_ACCESS_KEY: string; R2_ACCOUNT_ID: string; R2_BUCKET: string; ADMIN_ORIGIN: string;
}
const RECORDER_UID = 900001;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const API = 'https://api.sd-rtn.com/v1/apps';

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

const agoraAuth = (env: Env) => 'Basic ' + btoa(`${env.AGORA_CUSTOMER_ID}:${env.AGORA_CUSTOMER_SECRET}`);
async function agora(env: Env, path: string, body: object) {
  const r = await fetch(`${API}/${env.AGORA_APP_ID}/cloud_recording/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json;charset=utf-8', Authorization: agoraAuth(env) }, body: JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(`agora_${path}_${r.status}_${JSON.stringify(data).slice(0, 200)}`);
  return data;
}

async function startRecording(env: Env, rec: { id: string; media: string }, callId: string) {
  const cname = callId; // channel name = call id (same as the apps)
  const uid = String(RECORDER_UID);
  const token = RtcTokenBuilder.buildTokenWithUid(env.AGORA_APP_ID, env.AGORA_APP_CERTIFICATE, cname, RECORDER_UID, RtcRole.SUBSCRIBER, 3 * 3600, 3 * 3600);
  const acquire = await agora(env, 'acquire', { cname, uid, clientRequest: { resourceExpiredHour: 24, scene: 0 } });
  const resourceId = String(acquire.resourceId);
  const video = rec.media === 'video';
  const started = await agora(env, `resourceid/${resourceId}/mode/mix/start`, {
    cname, uid,
    clientRequest: {
      token,
      recordingConfig: {
        channelType: 0, streamTypes: video ? 2 : 0, maxIdleTime: 30, audioProfile: 1,
        ...(video ? { transcodingConfig: { width: 480, height: 640, fps: 15, bitrate: 600, mixedVideoLayout: 1, backgroundColor: '#000000' } } : {}),
        subscribeUidGroup: 0,
      },
      recordingFileConfig: { avFileType: ['hls', 'mp4'] },
      storageConfig: {
        vendor: 11, region: 0, bucket: env.R2_BUCKET, accessKey: env.R2_ACCESS_KEY_ID, secretKey: env.R2_SECRET_ACCESS_KEY,
        fileNamePrefix: ['rec', rec.id], extensionParams: { endpoint: `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` },
      },
    },
  });
  await rpc(env, 'call_rec_mark', { p_id: rec.id, p_status: 'recording', p_resource: resourceId, p_sid: String(started.sid), p_files: null, p_error: null });
}

async function user(env: Env, jwt: string) {
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}` } });
  return r.ok;
}

async function stopAgora(env: Env, row: { id: string; call_id: string; resource_id: string | null; sid: string | null }) {
  if (!row.resource_id || !row.sid) return;
  await agora(env, `resourceid/${row.resource_id}/sid/${row.sid}/mode/mix/stop`, { cname: row.call_id, uid: String(RECORDER_UID), clientRequest: { async_stop: true } }).catch(() => null);
}

/** Cron: finished recordings -> keep only the mp4/m4a files, remember them; uploaded > 1h -> delete from R2. */
async function sweep(env: Env) {
  const rows = (await rpc(env, 'call_rec_pending', {})) as Array<{ id: string; call_id: string; status: string; resource_id: string | null; sid: string | null; started_at: string; delete_after: string | null }>;
  for (const row of rows) {
    const prefix = `rec/${row.id}/`;
    const list = await env.REC_BUCKET.list({ prefix });
    if (row.status === 'uploaded') {
      await env.REC_BUCKET.delete(list.objects.map((o) => o.key));
      await rpc(env, 'call_rec_mark', { p_id: row.id, p_status: 'deleted', p_resource: null, p_sid: null, p_files: [], p_error: null });
      continue;
    }
    const media = list.objects.filter((o) => /\.(mp4|m4a)$/i.test(o.key));
    const age = Date.now() - Date.parse(row.started_at);
    if (media.length) {
      const hls = list.objects.filter((o) => !/\.(mp4|m4a)$/i.test(o.key)).map((o) => o.key);
      if (hls.length) await env.REC_BUCKET.delete(hls);
      await rpc(env, 'call_rec_mark', { p_id: row.id, p_status: 'uploaded', p_resource: null, p_sid: null, p_files: media.map((o) => ({ key: o.key, size: o.size })), p_error: null });
    } else if (age > 4 * 3600 * 1000) {
      await stopAgora(env, row);
      await rpc(env, 'call_rec_mark', { p_id: row.id, p_status: 'failed', p_resource: null, p_sid: null, p_files: null, p_error: 'no_file_found' });
    }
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
      if (req.method === 'POST' && (url.pathname === '/start' || url.pathname === '/stop')) {
        const { callId } = (await req.json()) as { callId?: string };
        if (!callId || !UUID.test(callId)) return json(env, req, { error: 'bad_request' }, 400);
        if (url.pathname === '/start') {
          const begin = (await rpc(env, 'call_recording_begin', { p_call: callId }, jwt)) as { ok: boolean; reason?: string; id?: string; media?: string; new?: boolean };
          if (!begin.ok) return json(env, req, begin);
          if (begin.new) await startRecording(env, { id: begin.id!, media: begin.media! }, callId).catch(async (e) => {
            await rpc(env, 'call_rec_mark', { p_id: begin.id, p_status: 'failed', p_resource: null, p_sid: null, p_files: null, p_error: String(e).slice(0, 300) });
            throw e;
          });
          return json(env, req, { ok: true });
        }
        // stop: only a party of the call (begin re-checks) can stop; result is finalized by the cron sweep
        const begin = (await rpc(env, 'call_recording_begin', { p_call: callId }, jwt).catch(() => null)) as { ok?: boolean; id?: string } | null;
        if (begin?.ok) {
          const rows = (await rpc(env, 'call_rec_pending', {})) as Array<{ id: string; call_id: string; resource_id: string | null; sid: string | null }>;
          const row = rows.find((x) => x.id === begin.id);
          if (row) await stopAgora(env, row);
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
