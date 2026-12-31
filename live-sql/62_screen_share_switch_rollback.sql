-- Undo 62: screen share always allowed again (the live function from before 62), switch and flag removed.
begin;
create or replace function public.admin_screen_share_request(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('support.manage'); r support_private.screen_shares%rowtype; prof record;
begin
  perform support_private.screen_share_sweep();
  select id, role, phone into prof from public.profiles where id = p_user;
  if not found or prof.role not in ('a', 'b') or prof.phone like 'deleted:%' then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from support_private.screen_shares where user_id = p_user and status in ('requested', 'accepted')) then
    raise exception 'already_open' using errcode = '55000'; end if;
  if support_private.screen_share_busy(p_user) then raise exception 'user_in_session' using errcode = '55000'; end if;
  insert into support_private.screen_shares (user_id, admin_id) values (p_user, actor) returning * into r;
  perform admin_core.write_audit(actor, 'screen_share.request', 'profile', p_user::text, 'Support screen share request', null,
    jsonb_build_object('share_id', r.id), 'rpc');
  return jsonb_build_object('id', r.id, 'status', r.status, 'expires_at', r.expires_at);
end $$;
drop function if exists public.admin_screen_share_enabled(boolean);
delete from growth.feature_flags where key = 'support.screen_share';
commit;
