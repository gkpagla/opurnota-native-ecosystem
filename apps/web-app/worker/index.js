// Worker for the web version of the apps. Static files (the Expo web export in ../dist) are served as a SPA.
//
// Everything the OLD live site still owns is passed through unchanged:
//   /api/*  (Agora token, push, TURN: the APKs call these too), /_next/* (old pages' files),
//   the /admin redirect and /.well-known/*. (Terms, privacy, refund, about, safety open in the app, like the APK.)
// Live mode: the old worker is reached through the OLD service binding with the original request, so the
//   answers are exactly what they were before. Test mode (no binding): /api/* is forwarded to API_ORIGIN.
// APK download that never changes address: /get/guest and /get/listener send the phone to the newest production APK
// (read from the OTA server's latest.json each time, so a new release needs no web change).
const OTA_BASE = 'https://opurnota-ota.opurnota-bd.workers.dev';
async function latestApk(app, env) {
  const base = env.OTA_BASE || OTA_BASE;
  const res = await fetch(`${base}/dl/${app}/production/latest.json`, { cf: { cacheTtl: 60 } });
  if (!res.ok) throw new Error('manifest ' + res.status);
  const manifest = await res.json();
  const url = new URL(String(manifest.apkUrl));
  if (url.protocol !== 'https:' || !url.pathname.endsWith('.apk')) throw new Error('bad apk url');
  return url.toString();
}

const OLD_OWNED = /^\/(api|_next|\.well-known)(\/|$)|^\/admin(\/|$)/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const get = /^\/get\/(guest|listener)\/?$/.exec(url.pathname);
    if (get) {
      try { return Response.redirect(await latestApk(get[1], env), 302); }
      catch { return new Response('অ্যাপ এখন পাওয়া যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8' } }); }
    }
    // Approximate area of the caller (country, region, city, network) from Cloudflare's own IP data. Nothing is sent to any
    // outside service and the visitor is not asked for anything. Read once, when a visitor taps a call button.
    if (url.pathname === '/where') {
      const cf = request.cf || {};
      const body = { country: cf.country || null, region: cf.region || null, city: cf.city || null, net: cf.asOrganization || null, t: Date.now() };
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    if (OLD_OWNED.test(url.pathname)) {
      if (env.OLD) return env.OLD.fetch(request);
      if (env.API_ORIGIN && url.pathname.startsWith('/api/')) {
        const target = new URL(url.pathname + url.search, env.API_ORIGIN);
        const headers = new Headers(request.headers);
        headers.delete('origin');
        headers.delete('referer');
        return fetch(new Request(target, { method: request.method, headers, body: request.body, redirect: 'manual' }));
      }
    }
    return env.ASSETS.fetch(request);
  },
};
