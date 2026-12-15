// Serves the APK download page and the release files written by android-release.yml:
//   /                                        -> apps/download-page/index.html
//   /<guest|listener>/<production|beta>/<file> -> R2 bucket "opurnota-downloads" (read only)
// Same domain for both, so the page needs no CORS and the bucket needs no public access.

const FILE = /^\/(guest|listener)\/(production|beta)\/([A-Za-z0-9][A-Za-z0-9._-]{0,120})$/;

const TYPES = {
  apk: 'application/vnd.android.package-archive',
  json: 'application/json; charset=utf-8',
  sha256: 'text/plain; charset=utf-8',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('ok');
    const m = FILE.exec(url.pathname);
    if (!m) return env.ASSETS.fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    }
    const [, app, channel, name] = m;
    const key = `${app}/${channel}/${name}`;
    const object = request.method === 'HEAD'
      ? await env.DOWNLOADS.head(key)
      : await env.DOWNLOADS.get(key, { range: request.headers, onlyIf: request.headers });
    if (!object) return new Response('Not found', { status: 404 });

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('etag', object.httpEtag);
    headers.set('accept-ranges', 'bytes');
    headers.set('x-content-type-options', 'nosniff');
    const ext = name.split('.').pop();
    if (TYPES[ext]) headers.set('content-type', TYPES[ext]);
    // latest.json changes every release; APK files never change once published.
    headers.set('cache-control', name === 'latest.json' ? 'no-cache, max-age=0' : 'public, max-age=31536000, immutable');
    if (ext === 'apk') headers.set('content-disposition', `attachment; filename="${name}"`);

    if (request.method === 'HEAD') {
      headers.set('content-length', String(object.size));
      return new Response(null, { headers });
    }
    if (!('body' in object) || object.body === undefined) return new Response(null, { status: 304, headers });
    if (object.range && 'offset' in object.range) {
      const start = object.range.offset ?? 0;
      const len = object.range.length ?? object.size - start;
      headers.set('content-range', `bytes ${start}-${start + len - 1}/${object.size}`);
      headers.set('content-length', String(len));
      return new Response(object.body, { status: 206, headers });
    }
    headers.set('content-length', String(object.size));
    return new Response(object.body, { headers });
  },
};
