import { supabase } from './supabase';

/** Same media Worker the admin website uses (private files, only the chat's user and admins can open them). */
export const MEDIA_URL = 'https://opurnota-chat-media.opurnota-bd.workers.dev';
const PART = 32 * 1024 * 1024;

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = Math.floor(Math.random() * 16);
  return (c === 'x' ? r : (r & 3) | 8).toString(16);
});

async function jwt(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new Error('signed_out');
  return t;
}

async function call(path: string, init: RequestInit = {}) {
  const r = await fetch(MEDIA_URL + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${await jwt()}` } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string })?.error === 'cap' ? 'cap' : 'upload_failed');
  return body as Record<string, any>;
}

export type Uploaded = { kind: 'image' | 'video'; key: string; thumb: string | null };

/** Uploads a picked photo/video (private "s-" file). Videos go up in 32 MB parts, so there is no size limit per file. */
export async function uploadPicked(uri: string, kind: 'image' | 'video', onProgress: (f: number) => void): Promise<Uploaded> {
  const id = 's-' + uuid();
  const blob = await (await fetch(uri)).blob();
  if (kind === 'image') {
    await call(`/put?key=${id}.jpg`, { method: 'PUT', body: blob });
    onProgress(1);
    return { kind, key: `${id}.jpg`, thumb: null };
  }
  const { uploadId } = await call('/mp/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, size: blob.size }) });
  const parts: Array<{ partNumber: number; etag: string }> = [];
  try {
    for (let offset = 0, n = 1; offset < blob.size; offset += PART, n++) {
      const { etag } = await call(`/mp/part?id=${id}&uploadId=${encodeURIComponent(String(uploadId))}&n=${n}`, { method: 'PUT', body: blob.slice(offset, offset + PART) });
      parts.push({ partNumber: n, etag: String(etag) });
      onProgress(Math.min(1, (offset + PART) / blob.size));
    }
    await call('/mp/done', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, uploadId, parts }) });
  } catch (e) {
    await call('/mp/abort', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, uploadId }) }).catch(() => undefined);
    throw e;
  }
  return { kind, key: `${id}.mp4`, thumb: null };
}

/** One-hour private links for chat files (the Worker asks the database whether this admin may see them). */
export async function signKeys(keys: string[]): Promise<Record<string, string>> {
  const list = keys.filter(Boolean).slice(0, 4);
  if (!list.length) return {};
  const r = await fetch(MEDIA_URL + '/s/sign', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await jwt()}` }, body: JSON.stringify({ keys: list }) });
  if (!r.ok) throw new Error('sign_failed');
  return ((await r.json()) as { urls?: Record<string, string> }).urls ?? {};
}

/** Removes the files of a deleted message (best effort; they also expire after 7 days). */
export async function deleteKeys(keys: string[]) {
  if (!keys.length) return;
  await call('/del', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys }) });
}
