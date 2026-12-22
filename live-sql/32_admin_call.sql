-- Admin -> user free audio call (rings like a phone call). Reuses support_private.screen_shares with kind='call'
-- (same accept/decline, Agora token route, busy rule: never while the user is in a paid call/session). No wallet or earnings touched.
-- Request rings for 60 s. Needs 31_screen_share.sql first. Rollback: drop function public.admin_call_request(uuid), drop trigger
-- screen_share_call_push on support_private.screen_shares, drop function native_push.notify_share(), re-run the old screen_share_pending from 31, drop column kind.
alter table support_private.screen_shares add column if not exists kind text not null default 'screen' check (kind in ('screen', 'call'));

create or replace function public.admin_call_request(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('users.manage'); r support_private.screen_shares%rowtype; prof record;
begin
  perform support_private.screen_share_sweep();
  select id, role, phone into prof from public.profiles where id = p_user;
  if not found or prof.role not in ('a', 'b') or prof.phone like 'deleted:%' then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from support_private.screen_shares where user_id = p_user and status in ('requested', 'accepted')) then
    raise exception 'already_open' using errcode = '55000'; end if;
  if support_private.screen_share_busy(p_user) then raise exception 'user_in_session' using errcode = '55000'; end if;
  insert into support_private.screen_shares (user_id, admin_id, kind, expires_at) values (p_user, actor, 'call', now() + interval '60 seconds') returning * into r;
  perform admin_core.write_audit(actor, 'admin_call.request', 'profile', p_user::text, 'Admin call to user', null,
    jsonb_build_object('share_id', r.id), 'rpc');
  return jsonb_build_object('id', r.id, 'status', r.status, 'expires_at', r.expires_at);
end $$;

create or replace function public.screen_share_pending() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r support_private.screen_shares%rowtype;
begin
  if me is null then return null; end if;
  perform support_private.screen_share_sweep();
  select * into r from support_private.screen_shares where user_id = me and status in ('requested', 'accepted')
    order by created_at desc limit 1;
  if not found then return null; end if;
  if r.status = 'accepted' and support_private.screen_share_busy(me) then
    update support_private.screen_shares set status = 'ended', ended_at = now(), ended_by = 'session_started' where id = r.id;
    return null;
  end if;
  return jsonb_build_object('id', r.id, 'status', r.status, 'expires_at', r.expires_at, 'kind', r.kind);
end $$;

create or replace function native_push.notify_share() returns trigger
language plpgsql security definer set search_path = '' as $$
declare url text; secret text; tokens jsonb;
begin
  if NEW.kind <> 'call' then return NEW; end if;
  if TG_OP = 'UPDATE' and not (OLD.status = 'requested' and NEW.status <> 'requested') then return NEW; end if;
  select jsonb_agg(t) into tokens from native_push.live_tokens(NEW.user_id) t;
  if tokens is null then return NEW; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'opurnota_native_push_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'opurnota_native_push_secret' limit 1;
  if url is null or secret is null then return NEW; end if;
  perform net.http_post(url := url,
    body := jsonb_build_object('type', case when TG_OP = 'INSERT' then 'admin_call' else 'session_closed' end,
      'dispatch_id', NEW.id, 'media', 'audio', 'caller', 'অপূর্নতা সাপোর্ট',
      'expires_at_ms', (extract(epoch from NEW.expires_at) * 1000)::bigint, 'tokens', tokens),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 4000);
  return NEW;
exception when others then
  raise warning 'Admin call push unavailable (%)', SQLSTATE;
  return NEW;
end $$;
revoke all on function native_push.notify_share() from public, anon, authenticated;
drop trigger if exists screen_share_call_push on support_private.screen_shares;
create trigger screen_share_call_push after insert or update of status on support_private.screen_shares
for each row execute function native_push.notify_share();

revoke all on function public.admin_call_request(uuid) from public, anon;
grant execute on function public.admin_call_request(uuid) to authenticated;
