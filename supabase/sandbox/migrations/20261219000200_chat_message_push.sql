-- Push notification for every new chat message (GK 2026-12-16). Sent to the OTHER person's signed-in phones
-- through the same Edge Function native-push (type 'chat_message'). No message text is sent: only the sender's nickname.
-- Needs the vault secrets opurnota_native_push_url / opurnota_native_push_secret (already used for session ringing).
create or replace function native_push.notify_chat_message()
returns trigger language plpgsql security definer set search_path to '' as $$
declare c chat.conversations%rowtype; target uuid; tokens jsonb; url text; secret text; sender text;
begin
  select * into c from chat.conversations where id = new.conversation_id;
  if not found then return new; end if;
  target := case when new.sender_id = c.guest_id then c.listener_id else c.guest_id end;
  select jsonb_agg(t) into tokens from native_push.live_tokens(target) t;
  if tokens is null then return new; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'opurnota_native_push_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'opurnota_native_push_secret' limit 1;
  if url is null or secret is null then return new; end if;
  select nickname into sender from public.profiles where id = new.sender_id;
  perform net.http_post(
    url := url,
    body := jsonb_build_object('type', 'chat_message', 'conversation_id', new.conversation_id, 'sender', coalesce(sender, ''), 'tokens', tokens),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 4000);
  return new;
exception when others then
  raise warning 'Chat push unavailable (%)', sqlstate;
  return new;
end $$;
revoke all on function native_push.notify_chat_message() from public, anon, authenticated;
drop trigger if exists chat_message_native_push on chat.messages;
create trigger chat_message_native_push after insert on chat.messages
  for each row execute function native_push.notify_chat_message();
