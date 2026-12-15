-- Optional, STAGING ONLY, run by hand once: calls the native-broadcast function every minute so scheduled broadcasts go out.
-- Needs pg_cron + pg_net and Vault secrets opurnota_native_broadcast_url (the function URL) and opurnota_native_push_secret.
select cron.schedule('opurnota-native-broadcast', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'opurnota_native_broadcast_url' limit 1),
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'opurnota_native_push_secret' limit 1)),
    timeout_milliseconds := 55000)
  where exists (select 1 from native_push.broadcasts where status = 'scheduled' and scheduled_at <= now());
$$);
