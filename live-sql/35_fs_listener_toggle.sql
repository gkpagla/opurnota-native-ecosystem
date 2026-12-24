-- Full Friendly Session: each admin-selected Listener has an ON/OFF switch (default OFF) and must accept the 4-line agreement to turn it ON.
-- Only selected AND ON AND online Listeners count on the Guest card and ring. Admin sees a history (on/off log + session calls).
-- NOTE: after this runs, every already selected Listener is OFF until they turn it on themselves (their consent is explicit).
-- Additive. Rollback: update support_private.fs_listeners set enabled = true (everyone on again) or re-run the old fs_online_listeners from 33.
alter table support_private.fs_listeners add column if not exists enabled boolean not null default false;
alter table support_private.fs_listeners add column if not exists agreed_at timestamptz;

create table if not exists support_private.fs_log (
  id bigserial primary key,
  user_id uuid not null,
  action text not null check (action in ('on', 'off')),
  agreement text,
  at timestamptz not null default now()
);
alter table support_private.fs_log enable row level security;
revoke all on support_private.fs_log from public, anon, authenticated;

create or replace function support_private.fs_online_listeners(p_guest uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from support_private.fs_listeners f
    join public.profiles p on p.id = f.user_id and p.role = 'b'
    join public.presence s on s.user_id = p.id
  where f.enabled and s.is_online and not s.is_busy and s.accepts_video
    and not exists (select 1 from support_private.call_answer_reservations r where r.listener_id = p.id and r.hold_until > clock_timestamp())
    and support_private.presence_reachable(p.id, s.last_seen)
    and not support_private.is_blocked(p.id)
    and (p_guest is null or not safety.is_blocked_pair_media(p_guest, p.id, 'video'))
    and not growth.on_break(p.id);
$$;
revoke all on function support_private.fs_online_listeners(uuid) from public, anon, authenticated;

create or replace function public.fs_my_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('selected', true, 'enabled', f.enabled) from support_private.fs_listeners f where f.user_id = auth.uid()),
    jsonb_build_object('selected', false, 'enabled', false));
$$;

-- Listener turns it ON (after reading the agreement in the app) or OFF.
create or replace function public.fs_set_enabled(p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if not exists (select 1 from support_private.fs_listeners where user_id = me) then
    raise exception 'not_selected' using errcode = '42501'; end if;
  update support_private.fs_listeners set enabled = p_on, agreed_at = case when p_on then now() else agreed_at end where user_id = me;
  insert into support_private.fs_log(user_id, action, agreement) values (me, case when p_on then 'on' else 'off' end, case when p_on then 'v1' end);
  return p_on;
end $$;
revoke all on function public.fs_my_state(), public.fs_set_enabled(boolean) from public, anon;
grant execute on function public.fs_my_state(), public.fs_set_enabled(boolean) to authenticated;

create or replace function public.admin_fs_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.read');
begin
  return jsonb_build_object(
    'sessions', coalesce((select jsonb_agg(to_jsonb(s) - 'updated_at' order by s.created_at) from support_private.fs_sessions s), '[]'::jsonb),
    'listeners', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'selected', f.user_id is not null,
        'enabled', coalesce(f.enabled, false),
        'online', exists (select 1 from support_private.fs_online_listeners(null) o where o = p.id)) order by (f.user_id is null), p.nickname)
      from public.profiles p left join support_private.fs_listeners f on f.user_id = p.id where p.role = 'b' and p.phone not like 'deleted:%'), '[]'::jsonb));
end $$;

-- Admin history: Listener on/off log and finished/ongoing Full Friendly Session calls.
create or replace function public.admin_fs_history() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.read');
begin
  return jsonb_build_object(
    'log', coalesce((select jsonb_agg(x order by x.at desc) from (
        select l.at, l.action, l.agreement, p.nickname from support_private.fs_log l left join public.profiles p on p.id = l.user_id
        order by l.id desc limit 100) x), '[]'::jsonb),
    'calls', coalesce((select jsonb_agg(c order by c.at desc) from (
        select coalesce(d.media_at, d.closed_at, d.expires_at) at, d.state, d.fs_name name, d.fs_mode mode, d.fs_seconds seconds,
          d.fs_guest_paisa guest_paisa, d.fs_listener_paisa listener_paisa, d.paid_seconds connected_seconds,
          g.nickname guest, l.nickname listener,
          (select coalesce(sum(-paisa), 0) from public.cash_ledger where source = d.id and kind = 'charge') charged,
          (select coalesce(sum(paisa), 0) from public.cash_ledger where source = d.id and kind = 'refund') refunded,
          (select coalesce(sum(paisa), 0) from public.cash_ledger where source = d.id and kind = 'earning') earned
        from public.cash_dispatches d left join public.profiles g on g.id = d.caller_id left join public.profiles l on l.id = d.listener_id
        where d.fs_session_id is not null and (d.media_at is not null or d.state <> 'closed')
        order by coalesce(d.media_at, d.closed_at, d.expires_at) desc limit 100) c), '[]'::jsonb));
end $$;
revoke all on function public.admin_fs_overview(), public.admin_fs_history() from public, anon;
grant execute on function public.admin_fs_overview(), public.admin_fs_history() to authenticated;
