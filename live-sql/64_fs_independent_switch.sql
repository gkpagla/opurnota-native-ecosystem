-- Full Friendly Session switch works on its own (GK 28 Dec 2026).
-- Audio, video and Friendly are independent: a Listener with ONLY Friendly ON gets friendly calls only, no normal audio/video;
-- Friendly OFF = no friendly calls even when video is ON. "Online" now also covers Friendly (the app sets is_online = audio OR video OR Friendly).
-- Normal calls (cash_start_call, native_start_direct_call) and the Guest online lists already require accepts_audio / accepts_video, so they never reach
-- or list a Listener who is online only for Friendly. Billing, session time, the answer lock and the Guest side are unchanged.
-- The three live functions are patched in place from their CURRENT live text (one anchored replace each; fails loudly if the anchor is missing).
-- Nothing here changes any presence row: Listeners who are offline stay offline. Older app builds keep working.
-- Rollback: live-sql/64_fs_independent_switch_rollback.sql

-- 1) Friendly list / ring target: online + Friendly ON (video switch no longer needed).
create or replace function support_private.fs_online_listeners(p_guest uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from support_private.fs_listeners f
    join public.profiles p on p.id = f.user_id and p.role = 'b'
    join public.presence s on s.user_id = p.id
  where f.enabled and s.is_online and not s.is_busy
    and not exists (select 1 from support_private.call_answer_reservations r where r.listener_id = p.id and r.hold_until > clock_timestamp())
    and support_private.presence_reachable(p.id, s.last_seen)
    and not support_private.is_blocked(p.id)
    and (p_guest is null or not safety.is_blocked_pair_media(p_guest, p.id, 'video'))
    and not growth.on_break(p.id);
$$;
revoke all on function support_private.fs_online_listeners(uuid) from public, anon, authenticated;

-- 2) Incoming / answer / reserve: a Friendly dispatch is decided by the Friendly switch, every other call by accepts_audio / accepts_video as before.
do $$
declare
  def text;
  old_o constant text := $a$(CASE o.media WHEN 'audio' THEN s.accepts_audio WHEN 'video' THEN s.accepts_video ELSE false END)$a$;
  new_o constant text := $a$(CASE WHEN EXISTS (SELECT 1 FROM public.cash_dispatches fd WHERE fd.id=o.dispatch_id AND fd.fs_session_id IS NOT NULL) THEN EXISTS (SELECT 1 FROM support_private.fs_listeners ff WHERE ff.user_id=o.listener_id AND ff.enabled) ELSE (CASE o.media WHEN 'audio' THEN s.accepts_audio WHEN 'video' THEN s.accepts_video ELSE false END) END)$a$;
  old_d constant text := $a$(CASE d.media WHEN 'audio' THEN accepts_audio WHEN 'video' THEN accepts_video ELSE false END)$a$;
  new_d constant text := $a$(CASE WHEN d.fs_session_id IS NOT NULL THEN EXISTS (SELECT 1 FROM support_private.fs_listeners ff WHERE ff.user_id=actor AND ff.enabled) ELSE (CASE d.media WHEN 'audio' THEN accepts_audio WHEN 'video' THEN accepts_video ELSE false END) END)$a$;
begin
  def := pg_get_functiondef('public.cash_incoming()'::regprocedure);
  if position('ff.user_id=o.listener_id' in def) = 0 then
    if position(old_o in def) = 0 then raise exception 'cash_incoming anchor not found'; end if;
    execute replace(def, old_o, new_o);
  end if;
  def := pg_get_functiondef('public.cash_answer_call(uuid,boolean)'::regprocedure);
  if position('ff.user_id=actor' in def) = 0 then
    if position(old_d in def) = 0 then raise exception 'cash_answer_call anchor not found'; end if;
    execute replace(def, old_d, new_d);
  end if;
  def := pg_get_functiondef('public.cash_reserve_call_answer(uuid,uuid,boolean)'::regprocedure);
  if position('ff.user_id=actor' in def) = 0 then
    if position(old_d in def) = 0 then raise exception 'cash_reserve_call_answer anchor not found'; end if;
    execute replace(def, old_d, new_d);
  end if;
end $$;
