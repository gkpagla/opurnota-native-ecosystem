const statements = [
  {
    "relation": [
      "delegate_permission/common.handle_all_urls",
      "delegate_permission/common.get_login_creds"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "app.opurnota.guest",
      "sha256_cert_fingerprints": [
        "5F:D5:73:80:EA:70:91:FD:26:81:BC:AA:E3:2D:42:F5:40:0B:09:52:E4:32:C8:25:8B:0D:80:FF:E9:A9:CF:27"
      ]
    }
  },
  {
    "relation": [
      "delegate_permission/common.handle_all_urls",
      "delegate_permission/common.get_login_creds"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "app.opurnota.listener",
      "sha256_cert_fingerprints": [
        "5F:D5:73:80:EA:70:91:FD:26:81:BC:AA:E3:2D:42:F5:40:0B:09:52:E4:32:C8:25:8B:0D:80:FF:E9:A9:CF:27"
      ]
    }
  }
];
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== '/.well-known/assetlinks.json') return new Response('Not found', {status: 404});
    if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed', {status: 405});
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(statements), {
      headers: {'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'}
    });
  }
};
