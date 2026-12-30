import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, canEncodeVideo } from 'mediabunny';

/** Group chat photos and videos: made smaller in the browser, then sent to the media Worker (Cloudflare R2). */
export const MEDIA_URL = process.env.NEXT_PUBLIC_CHAT_MEDIA_URL || 'https://opurnota-chat-media.opurnota-bd.workers.dev';
const PART = 32 * 1024 * 1024;
const MAX_SIDE = 2048;
const SHORT_SIDE = 720;

export type Prepared = { kind: 'image' | 'video'; blob: Blob; w: number; h: number; thumb: Blob | null; note?: string };
export type Usage = { cap: number; used: number; media: number; ota: number; rec: number };

function toBlob(canvas: HTMLCanvasElement | OffscreenCanvas, quality: number): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/jpeg', quality });
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('blob'))), 'image/jpeg', quality));
}

/** Photo: keeps it sharp (long side up to 2048 px, JPEG), only shrinks what is bigger. */
export async function prepareImage(file: File): Promise<Prepared> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale); const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return { kind: 'image', blob: await toBlob(canvas, 0.85), w, h, thumb: null };
}

/** Video: short side 720 px (a normal "720p"), no time limit. Already small mp4 files go up as they are. */
export async function prepareVideo(file: File, onProgress: (fraction: number) => void): Promise<Prepared> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('no_video');
  const sw = track.displayWidth; const sh = track.displayHeight;
  const landscape = sw >= sh;
  let thumb: Blob | null = null;
  try {
    const sink = new CanvasSink(track, { width: 640 });
    const at = Math.min(1, Math.max(0, (await input.computeDuration()) / 2));
    const first = await track.getFirstTimestamp();
    const frame = await sink.getCanvas(Math.max(first, at));
    if (frame) thumb = await toBlob(frame.canvas as HTMLCanvasElement | OffscreenCanvas, 0.8);
  } catch { thumb = null; }
  const small = Math.min(sw, sh) <= SHORT_SIDE;
  if (small && file.type === 'video/mp4') return { kind: 'video', blob: file, w: sw, h: sh, thumb, note: 'original' };
  const outW = small ? sw : landscape ? Math.round((sw * SHORT_SIDE) / sh / 2) * 2 : SHORT_SIDE;
  const outH = small ? sh : landscape ? SHORT_SIDE : Math.round((sh * SHORT_SIDE) / sw / 2) * 2;
  const fallback = (note: string): Prepared => {
    if (file.type === 'video/mp4') return { kind: 'video', blob: file, w: sw, h: sh, thumb, note };
    throw new Error('cannot_convert');
  };
  if (!(await canEncodeVideo('avc'))) return fallback('no_encoder');
  try {
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input, output,
      video: landscape ? { height: SHORT_SIDE, codec: 'avc', bitrate: 2_500_000 } : { width: SHORT_SIDE, codec: 'avc', bitrate: 2_500_000 },
    });
    if (!conversion.isValid) return fallback('invalid');
    conversion.onProgress = p => onProgress(p);
    await conversion.execute();
    const buffer = (output.target as BufferTarget).buffer;
    if (!buffer) return fallback('empty');
    return { kind: 'video', blob: new Blob([buffer], { type: 'video/mp4' }), w: outW, h: outH, thumb };
  } catch {
    return fallback('failed');
  }
}

async function call(path: string, jwt: string, init: RequestInit = {}) {
  const r = await fetch(MEDIA_URL + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${jwt}` } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body?.error === 'cap' ? 'cap' : 'upload_failed');
  return body;
}

export async function fetchUsage(jwt: string): Promise<Usage> {
  return call('/usage', jwt);
}

/** Uploads the file and returns its key(s). Videos go up in 32 MB parts, so there is no size limit per file. */
export async function uploadPrepared(p: Prepared, jwt: string, onProgress: (fraction: number) => void, prefix = ''): Promise<{ key: string; thumb: string | null }> {
  const id = prefix + crypto.randomUUID();
  let thumbKey: string | null = null;
  if (p.thumb) {
    thumbKey = `${id}-t.jpg`;
    await call(`/put?key=${thumbKey}`, jwt, { method: 'PUT', body: p.thumb });
  }
  if (p.kind === 'image') {
    await call(`/put?key=${id}.jpg`, jwt, { method: 'PUT', body: p.blob });
    onProgress(1);
    return { key: `${id}.jpg`, thumb: thumbKey };
  }
  const { uploadId } = await call('/mp/start', jwt, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, size: p.blob.size }) });
  const parts: Array<{ partNumber: number; etag: string }> = [];
  try {
    for (let offset = 0, n = 1; offset < p.blob.size; offset += PART, n++) {
      const { etag } = await call(`/mp/part?id=${id}&uploadId=${encodeURIComponent(uploadId)}&n=${n}`, jwt, { method: 'PUT', body: p.blob.slice(offset, offset + PART) });
      parts.push({ partNumber: n, etag });
      onProgress(Math.min(1, (offset + PART) / p.blob.size));
    }
    await call('/mp/done', jwt, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, uploadId, parts }) });
  } catch (e) {
    await call('/mp/abort', jwt, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, uploadId }) }).catch(() => undefined);
    throw e;
  }
  return { key: `${id}.mp4`, thumb: thumbKey };
}

/** Removes the files of a deleted message from R2 (best effort: they also expire after 7 days). */
export async function deleteMedia(keys: string[], jwt: string): Promise<void> {
  if (!keys.length) return;
  await call('/del', jwt, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys }) });
}

/** Private links (one hour) for support/inbox files. The Worker asks the database whether this user may see each file. */
export async function signSupportUrls(keys: string[], jwt: string): Promise<Record<string, string>> {
  const list = keys.filter(Boolean).slice(0, 4);
  if (!list.length) return {};
  const r = await fetch(MEDIA_URL + '/s/sign', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` }, body: JSON.stringify({ keys: list }) });
  if (!r.ok) throw new Error('sign_failed');
  return ((await r.json()) as { urls?: Record<string, string> }).urls ?? {};
}
