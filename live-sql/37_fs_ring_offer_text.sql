-- Full Friendly Session: the closed-app / lock-screen ring shows WHICH offer is calling (name, minutes, what the Listener gets).
-- Reuses the 'caller' push field the 1.0.4 APK already shows on the full-screen call screen. Normal calls send no caller (unchanged).
-- Rollback: re-create native_push.notify_offer() without the 'caller' line (previous body is in the live DB history / 24_001_native_push.sql).
create or replace function native_push.notify_offer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare url text; secret text; tokens jsonb; fs record; label text;
begin
  if TG_OP = 'UPDATE' and not (OLD.state = 'ringing' and NEW.state = 'closed') then return NEW; end if;
  select jsonb_agg(t) into tokens from native_push.live_tokens(NEW.listener_id) t;
  if tokens is null then return NEW; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'opurnota_native_push_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'opurnota_native_push_secret' limit 1;
  if url is null or secret is null then return NEW; end if;
  if TG_OP = 'INSERT' then
    select fs_name, fs_seconds, fs_listener_paisa into fs from public.cash_dispatches where id = NEW.dispatch_id and fs_session_id is not null;
    if found then
      label := fs.fs_name || ' · ' || (fs.fs_seconds / 60) || ' মিনিট · আপনি পাবেন ৳' ||
        case when fs.fs_listener_paisa % 100 = 0 then (fs.fs_listener_paisa / 100)::text else to_char(fs.fs_listener_paisa / 100.0, 'FM999999990.00') end;
    end if;
  end if;
  perform net.http_post(
    url := url,
    body := jsonb_strip_nulls(jsonb_build_object(
      'type', case when TG_OP = 'INSERT' then 'incoming_session' else 'session_closed' end,
      'dispatch_id', NEW.dispatch_id, 'media', NEW.media, 'caller', label,
      'expires_at_ms', (extract(epoch from NEW.expires_at) * 1000)::bigint,
      'tokens', tokens)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 4000);
  return NEW;
exception when others then
  raise warning 'Native push unavailable (%)', SQLSTATE;
  return NEW;
end $$;
