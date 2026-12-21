// Worker for the web version of the apps. Static files (the Expo web export in ../dist) are served as a SPA.
//
// Everything the OLD live site still owns is passed through unchanged:
//   /api/*  (Agora token, push, TURN: the APKs call these too), /_next/* (old pages' files),
//   the /admin redirect and /.well-known/*. (Terms, privacy, refund, about, safety open in the app, like the APK.)
// Live mode: the old worker is reached through the OLD service binding with the original request, so the
//   answers are exactly what they were before. Test mode (no binding): /api/* is forwarded to API_ORIGIN.
const OLD_OWNED = /^\/(api|_next|\.well-known)(\/|$)|^\/admin(\/|$)/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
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
