# Transfer verification | 2026-12-12

## Completed

- User and Admin hosting, DNS and HTTPS now operate on Cloudflare. Login, guest registration and both home routes return HTTP 200. Admin route also returns HTTP 200. These checks do not constitute a signed-in user test.
- Production push trigger uses https://opurnota.app/api/push. Its authenticated empty-device probe from Supabase returned HTTP 200. No real notification was sent in that probe. New device subscriptions require user confirmation to replace the previous VAPID key.
- Push encryption and signing passed a synthetic workerd runtime check. Legacy Agora configuration fallback, new settings encryption and mismatched App ID rejection passed local mock checks.
- 104 checks passed on actual local PostgreSQL 17.12 and independently in GitHub Actions run https://github.com/gkpagla/opurnota-native-ecosystem/actions/runs/49027744496. The executable runner is in tests/current-live-parity. It uses current schema metadata and synthetic users. Its second stage reproduces current RLS policies, view security options and grants for real-role privacy, payment, admin MFA, bonus and announcement checks. The Current live rule parity workflow reruns this suite when its files change. Coverage and exclusions are documented there. Production financial rules and user records were not modified by these tests.
- Both live PWA manifests point to the correct Opurnota logo. All four 192/512-pixel icons were downloaded and compared against local source assets. Content hashes and PNG dimensions match.
- Private GitHub source and checkpoints saved. The Source backup workflow completed successfully. Artifacts expire after 30 days. Committed files persist independently of artifact retention.

## Remaining external requirements

- Actual phone audio/video call, background notification receipt and device-specific ringing behavior require device access. Current automated checks do not prove actual Agora certificate correctness or real push receipt.
- Registry RDAP reports client transfer prohibited. Registration date is 2026-12-10T17:54:19.549Z and expiry is 2027-12-10T17:54:19.549Z. The initial 60-day window ends around 2027-02-08T17:54:19.549Z. Final eligibility must be confirmed with the registrar. Registrant contact verification is complete.
- Vercel Pro cancellation/downgrade is not exposed by connected tools. Public Vercel guidance requires the owner to use Settings → Billing → Downgrade Plan and may require connected domains/stores to be moved first. Usage export includes Pro charges but does not establish outstanding invoice balance or cancellation status. The previously credited invoice must not be inferred to be open again from this usage export.
- Domain registration remains managed through Vercel. Nameserver migration does not transfer the registration. No domain/team deletion or paid registrar transfer was attempted.
- Google Drive sync is not configured. Optional wildcard/CAA copying was rejected by automatic approval review and was not applied. Both explicitly requested hostnames are configured on Cloudflare.

## Owner follow-up

Confirm the Pro downgrade screen's current requirements before any account/domain move. Confirm phone call and notification behavior. After those checks, close the remaining items here and in AI-Handoff-Checkpoint.md.
