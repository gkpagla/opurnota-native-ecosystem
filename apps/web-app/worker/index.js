// Test/staging worker for the web version of the apps. Static files come from ../dist (SPA).
// /api/* (Agora token, push, TURN) is forwarded server-side to the live website, so the browser sees one
// origin and no CORS problem. The live site itself is not touched.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const target = new URL(url.pathname + url.search, env.API_ORIGIN);
    const headers = new Headers(request.headers);
    headers.delete('origin');
    headers.delete('referer');
    headers.delete('cf-connecting-ip');
    return fetch(new Request(target, { method: request.method, headers, body: request.body, redirect: 'manual' }));
  },
};
