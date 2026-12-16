# Android App Links

Serves only `https://opurnota.app/.well-known/assetlinks.json` through Worker `opurnota-android-links`, zone route `opurnota.app/.well-known/assetlinks.json`.

The production Guest and Listener use the same signing certificate, verified against both successful 1.0.1 Android release logs. Statements authorize URL handling and first-party passkey association. This does not enable the server's native passkey feature flag or change Auth settings.

Role-specific links: `/guest/chat/<conversation-id>` and `/listener/chat/<conversation-id>`; `/home/a` opens Guest, `/home/b` opens Listener. For shared/root links Android uses the user's default app if both are installed. New native intent filters require APK 1.0.2; association alone cannot update 1.0.1.

Deployment uses the Cloudflare connector multipart Worker upload, then the exact-path zone route. No existing site Worker, bindings, secrets, routes, money or booking rules are replaced. Rollback: remove only this exact-path route and Worker.

Verified: live endpoint returned both production package IDs and the expected SHA-256, without redirects. Android's installed-app verification and passkey login still need device validation after the approved APK build.
