-- 114: Check Point (admin page). Phones with more than one account, per-account details, admin actions.
-- Run once in the live Supabase SQL editor. Safe to run twice. Rollback: 114_checkpoint_rollback.sql.
--
--  * Reading is read-only. NOTHING here blocks, charges or changes anything by itself: every change is an admin tap.
--  * Admin actions: free minute off/on (one account or all accounts of a phone), block/unblock (the existing block system),
--    "Thik ache" mark for a phone, note. Each is written to support_private.checkpoint_events and to the admin audit log.
--  * Free off: no session/billing function changes. A trigger on daily_free_usage sets the day's row to "60 s used" only for
--    accounts on the free-off list; turning it off also sets today's row and the next 60 days to 60 (so the start check refuses, no ringing). Admin free offers are NOT affected.
--    Turning free back on: future marker rows are removed; the free minute returns from the next Dhaka day (today's row is kept, it may be real use). Accounts not on the list behave exactly as before.
--  * account_guard.settings.block_over_device_limit is not touched (stays false).
--  * Suspend a phone (admin tap, until turned off or until a date): no NEW account from it. Existing accounts are not touched. Separate trigger a0_checkpoint_suspend on auth.users
--    (fails open) + one added check in account_guard_precheck so the app shows the usual 'device_limit' message.
begin;

create table if not exists support_private.checkpoint_free_off (
  user_id uuid primary key,
  reason text,
  set_by uuid,
  set_at timestamptz not null default now()
);
create table if not exists support_private.checkpoint_ok (
  device_hash text primary key,
  reason text,
  set_by uuid,
  set_at timestamptz not null default now()
);
-- Phone suspended for NEW accounts (admin decision). until null = until an admin turns it off; otherwise it simply ends at that time (checked at signup, no job).
create table if not exists support_private.checkpoint_suspended (
  device_hash text primary key,
  until timestamptz,
  reason text,
  set_by uuid,
  set_at timestamptz not null default now()
);
alter table support_private.checkpoint_suspended enable row level security;
revoke all on support_private.checkpoint_suspended from public, anon, authenticated;
create table if not exists support_private.checkpoint_events (
  id bigint generated always as identity primary key,
  device_hash text not null,
  user_id uuid,
  kind text not null check (kind in ('note', 'free_off', 'free_on', 'block', 'unblock', 'ok', 'unok', 'suspend', 'unsuspend')),
  detail text,
  by_user uuid,
  at timestamptz not null default now()
);
create index if not exists checkpoint_events_hash_idx on support_private.checkpoint_events(device_hash, at desc);
alter table support_private.checkpoint_free_off enable row level security;
alter table support_private.checkpoint_ok enable row level security;
alter table support_private.checkpoint_events enable row level security;
revoke all on support_private.checkpoint_free_off, support_private.checkpoint_ok, support_private.checkpoint_events from public, anon, authenticated;

-- Free minute off: NO session or billing function is changed. A trigger on daily_free_usage makes the day's row start at
-- 60 used seconds (free minute already used) ONLY for an account on the free-off list. Everyone else: row untouched.
create or replace function support_private.checkpoint_free_trg() returns trigger
language plpgsql security definer set search_path to '' as $t$
begin
  if exists (select 1 from support_private.checkpoint_free_off where user_id = new.user_id) then new.used_seconds := 60; end if;
  return new;
end $t$;
revoke all on function support_private.checkpoint_free_trg() from public, anon, authenticated;
drop trigger if exists checkpoint_free_before_insert on public.daily_free_usage;
create trigger checkpoint_free_before_insert before insert on public.daily_free_usage
  for each row execute function support_private.checkpoint_free_trg();

-- Suspended phone: no NEW account can be opened. Separate small trigger (fires before account_guard's, its own function is untouched).
-- Only phone-style signups (…@kothabolar.app) with a device_hash in the signup data are looked at. Web visitor accounts (…@opurnota.app) are not.
-- If this check itself fails for any reason, the signup goes through exactly as today.
create or replace function support_private.checkpoint_suspend_trg() returns trigger
language plpgsql security definer set search_path to '' as $t$
declare dh text; hit boolean := false;
begin
  begin
    if account_guard.identity_from_email(new.email) is not null then
      dh := case when (new.raw_user_meta_data->>'device_hash') ~ '^[0-9a-f]{64}$' then new.raw_user_meta_data->>'device_hash' end;
      if dh is not null then
        select exists (select 1 from support_private.checkpoint_suspended x where x.device_hash = dh and (x.until is null or x.until > now())) into hit;
      end if;
    end if;
  exception when others then hit := false;
  end;
  if hit then raise exception 'device_limit' using errcode = '22023'; end if;
  return new;
end $t$;
revoke all on function support_private.checkpoint_suspend_trg() from public, anon, authenticated;
drop trigger if exists a0_checkpoint_suspend on auth.users;
create trigger a0_checkpoint_suspend before insert on auth.users for each row execute function support_private.checkpoint_suspend_trg();

-- The apps ask account_guard_precheck before signUp and show the clear message for 'device_limit' ("এই ফোন থেকে আর নতুন একাউন্ট খোলা যাবে না…").
-- Live definition copied unchanged; ONE added check (marked) returns the same 'device_limit' for a suspended phone.
create or replace function public.account_guard_precheck(p_identity text, p_role text, p_birth_date date, p_device_hash text default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  r text := account_guard.norm_role(p_role);
  kind text := account_guard.identity_kind(p_identity);
  s account_guard.settings;
begin
  select * into s from account_guard.settings;
  if kind is null then return jsonb_build_object('ok', false, 'error', 'invalid_phone'); end if;
  if kind = 'intl' and not account_guard.flag('auth.international_phone_enabled', r) then
    return jsonb_build_object('ok', false, 'error', 'international_disabled');
  end if;
  if p_birth_date is null then return jsonb_build_object('ok', false, 'error', 'birth_date_required'); end if;
  if account_guard.under_18(p_birth_date) then return jsonb_build_object('ok', false, 'error', 'under_18'); end if;
  if account_guard.is_registered(p_identity) then return jsonb_build_object('ok', false, 'error', 'already_registered'); end if;
  if s.block_over_device_limit and p_device_hash ~ '^[0-9a-f]{64}$'
     and account_guard.device_account_count(p_device_hash) >= s.max_accounts_per_device then
    return jsonb_build_object('ok', false, 'error', 'device_limit');
  end if;
  begin  -- Check Point (added)
    if p_device_hash ~ '^[0-9a-f]{64}$' and exists (select 1 from support_private.checkpoint_suspended x where x.device_hash = p_device_hash and (x.until is null or x.until > now())) then
      return jsonb_build_object('ok', false, 'error', 'device_limit');
    end if;
  exception when others then null;
  end;
  return jsonb_build_object('ok', true, 'otp_required', account_guard.otp_active(r));
end;
$function$;

-- Read: phones with more than one account -----------------------------------------------------------------------------
-- p_filter: 'all' (not marked ok) | 'new' (an account made in the last 7 days) | 'mixed' (Guest + Listener) | 'ok' (marked Thik ache)
create or replace function public.admin_checkpoint_list(p_filter text default 'all', p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare
  today date := (now() at time zone 'Asia/Dhaka')::date;
  res jsonb;
begin
  perform admin_core.require('users.read');
  with dev as materialized (
    select ds.device_hash, ds.user_id, ds.platform, ds.first_seen, ds.last_seen, ds.seen_count, p.role, p.created_at as joined
    from account_guard.device_signals ds join public.profiles p on p.id = ds.user_id and p.role in ('a', 'b')
  ), multi as materialized (
    select device_hash, count(distinct user_id) n, bool_or(role = 'a') has_a, bool_or(role = 'b') has_b,
      max(last_seen) last_seen, min(first_seen) first_seen, bool_or(joined > now() - interval '7 days') has_new
    from dev group by device_hash having count(distinct user_id) > 1
  ), dfree as (
    -- days on which 2+ accounts of the phone really got the daily free minute (from finished calls, not from the 60 s marker rows)
    select x.device_hash, count(*) filter (where x.c >= 2) days_double, count(*) filter (where x.c >= 2 and x.day = today) today_double
    from (
      select m.device_hash, (d.media_at at time zone 'Asia/Dhaka')::date as day, count(distinct d.caller_id) c
      from multi m join dev v on v.device_hash = m.device_hash
      join public.cash_dispatches d on d.caller_id = v.user_id and d.state = 'closed' and d.fs_session_id is null and d.free_offer_id is null
        and d.media_at is not null and coalesce(d.free_seconds, 0) > 0 and d.media_at >= now() - interval '90 days'
        and least(d.closed_at, d.stop_at) > d.media_at
      group by 1, 2) x
    group by x.device_hash
  ), shown as (
    select m.*, coalesce(df.days_double, 0) days_double, coalesce(df.today_double, 0) today_double, (o.device_hash is not null) is_ok, o.reason ok_reason
    from multi m left join dfree df using (device_hash) left join support_private.checkpoint_ok o using (device_hash)
  ), page as (
    select * from shown s
    where case coalesce(p_filter, 'all')
      when 'ok' then s.is_ok when 'new' then s.has_new and not s.is_ok when 'mixed' then s.has_a and s.has_b and not s.is_ok
      else not s.is_ok end
    order by s.last_seen desc, s.device_hash limit 31 offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'summary', jsonb_build_object(
      'phones', (select count(*) from shown where not is_ok), 'accounts', (select coalesce(sum(n), 0) from shown where not is_ok),
      'double_free_today', (select count(*) from shown where today_double > 0), 'ok_phones', (select count(*) from shown where is_ok)),
    'has_more', (select count(*) > 30 from page),
    'phones', coalesce((select jsonb_agg(ph order by (ph->>'last_seen') desc, ph->>'device_hash') from (
      select jsonb_build_object('device_hash', pg.device_hash, 'accounts', pg.n, 'has_guest', pg.has_a, 'has_listener', pg.has_b,
        'first_seen', pg.first_seen, 'last_seen', pg.last_seen, 'days_double_free', pg.days_double, 'today_double_free', pg.today_double,
        'ok', pg.is_ok, 'ok_reason', pg.ok_reason,
        'suspend', (select jsonb_build_object('until', x.until, 'reason', x.reason) from support_private.checkpoint_suspended x where x.device_hash = pg.device_hash and (x.until is null or x.until > now())),
        'users', (select jsonb_agg(jsonb_build_object(
            'id', p.id, 'nickname', p.nickname, 'phone', p.phone, 'role', p.role, 'joined', p.created_at,
            'platform', d.platform, 'first_seen', d.first_seen, 'last_seen', d.last_seen, 'seen_count', d.seen_count,
            'balance', coalesce(w.balance_paisa, 0),
            'added', coalesce((select sum(r.paisa) from public.cash_requests r where r.user_id = p.id and r.kind = 'deposit' and r.status = 'approved'), 0),
            'daily_seconds', fr.ds, 'daily_days', fr.dd, 'daily_cost', fr.dc, 'offer_seconds', fr.os, 'offer_cost', fr.oc,
            'free_off', exists (select 1 from support_private.checkpoint_free_off f where f.user_id = p.id),
            'blocked', coalesce((select t.blocked from public.support_threads t where t.user_id = p.id), false),
            'closed', exists (select 1 from support_private.closed_accounts c where c.user_id = p.id),
            'rejected_deposits', (select count(*) from public.cash_requests r where r.user_id = p.id and r.kind = 'deposit' and r.status = 'rejected'),
            'chat_violations', (select count(*) from chat.violations v where v.user_id = p.id),
            'chat_suspensions', (select count(*) from chat.suspensions s where s.user_id = p.id),
            'reports', (select count(*) from public.reports r where r.reported_id = p.id),
            'blocks_received', (select count(*) from safety.user_blocks b where b.blocked_id = p.id),
            'ip', (select host(s.ip) from auth.sessions s where s.user_id = p.id order by coalesce(s.refreshed_at, s.updated_at, s.created_at) desc limit 1),
            'agent', (select left(s.user_agent, 120) from auth.sessions s where s.user_id = p.id order by coalesce(s.refreshed_at, s.updated_at, s.created_at) desc limit 1),
            'web', (select jsonb_build_object('ip', wd.ip, 'fp', wd.fp, 'info', wd.info) from webvisitor.devices wd where wd.user_id = p.id order by wd.day desc limit 1)
          ) order by d.last_seen desc)
          from dev d join public.profiles p on p.id = d.user_id left join public.cash_wallets w on w.user_id = p.id
          cross join lateral (
            select coalesce(sum(case when c.free_offer_id is null then least(c.el, coalesce(c.free_seconds, 0)) end), 0)::int ds,
                   count(distinct c.day) filter (where c.free_offer_id is null and least(c.el, coalesce(c.free_seconds, 0)) > 0)::int dd,
                   coalesce(sum(case when c.free_offer_id is null then c.cost end), 0)::bigint dc,
                   coalesce(sum(case when c.free_offer_id is not null then coalesce(c.free_offer_seconds, c.el) end), 0)::int os,
                   coalesce(sum(case when c.free_offer_id is not null then c.cost end), 0)::bigint oc
            from (select y.*, mainacct.free_cost_of(y.id) cost from (
              select q.id, q.free_offer_id, q.free_seconds, q.free_offer_seconds, (q.media_at at time zone 'Asia/Dhaka')::date as day,
                     greatest(0, floor(extract(epoch from least(q.closed_at, q.stop_at) - q.media_at))::int) el
              from public.cash_dispatches q
              where q.caller_id = p.id and q.state = 'closed' and q.fs_session_id is null and q.media_at is not null
                and (q.free_offer_id is not null or coalesce(q.free_seconds, 0) > 0)) y) c
          ) fr
          where d.device_hash = pg.device_hash),
        'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'detail', e.detail, 'user_id', e.user_id, 'by', coalesce(a.nickname, 'Admin'), 'at', e.at) order by e.at desc)
          from (select * from support_private.checkpoint_events x where x.device_hash = pg.device_hash order by x.at desc limit 8) e
          left join public.profiles a on a.id = e.by_user), '[]'::jsonb)
      ) ph from (select * from page order by last_seen desc, device_hash limit 30) pg) q), '[]'::jsonb)
  ) into res;
  return res;
end $f$;

-- Actions (each needs a reason / note, each is logged) ----------------------------------------------------------------
create or replace function public.admin_checkpoint_free(p_hash text, p_users uuid[], p_off boolean, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $f$
declare actor uuid := admin_core.require('users.manage'); r text := nullif(btrim(p_reason), ''); n integer := 0; u uuid;
begin
  if p_off is null or r is null or char_length(r) > 300 or coalesce(array_length(p_users, 1), 0) not between 1 and 50 then raise exception 'Invalid request' using errcode = '22023'; end if;
  foreach u in array p_users loop
    if not exists (select 1 from account_guard.device_signals s where s.device_hash = p_hash and s.user_id = u) then continue; end if;
    if p_off then
      insert into support_private.checkpoint_free_off(user_id, reason, set_by) values (u, r, actor) on conflict (user_id) do nothing;
      -- today and the next 60 days start as "free minute used", so a Guest with no balance is refused at the start instead of ringing Listeners.
      insert into public.daily_free_usage(user_id, usage_date, used_seconds)
        select u, g::date, 60 from generate_series((now() at time zone 'Asia/Dhaka')::date, (now() at time zone 'Asia/Dhaka')::date + 60, interval '1 day') g
        on conflict (user_id, usage_date) do update set used_seconds = greatest(public.daily_free_usage.used_seconds, 60), updated_at = now();
    else
      delete from support_private.checkpoint_free_off where user_id = u;
      delete from public.daily_free_usage where user_id = u and usage_date > (now() at time zone 'Asia/Dhaka')::date and used_seconds = 60;
    end if;
    get diagnostics n = row_count;
    insert into support_private.checkpoint_events(device_hash, user_id, kind, detail, by_user) values (p_hash, u, case when p_off then 'free_off' else 'free_on' end, r, actor);
    perform admin_core.write_audit(actor, case when p_off then 'checkpoint.free_off' else 'checkpoint.free_on' end, 'profile', u::text, 'Check Point: free minute ' || case when p_off then 'off' else 'on' end, null, jsonb_build_object('reason', r), 'rpc');
  end loop;
  return coalesce(array_length(p_users, 1), 0);
end $f$;

create or replace function public.admin_checkpoint_block(p_hash text, p_user uuid, p_blocked boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $f$
declare actor uuid := admin_core.require('users.manage'); r text := nullif(btrim(p_reason), '');
begin
  if p_blocked is null or r is null or char_length(r) > 300 then raise exception 'Invalid request' using errcode = '22023'; end if;
  if not exists (select 1 from account_guard.device_signals s where s.device_hash = p_hash and s.user_id = p_user) then raise exception 'Account not on this phone'; end if;
  perform public.admin_set_user_blocked(p_user, p_blocked);
  insert into support_private.checkpoint_events(device_hash, user_id, kind, detail, by_user) values (p_hash, p_user, case when p_blocked then 'block' else 'unblock' end, r, actor);
  perform admin_core.write_audit(actor, case when p_blocked then 'checkpoint.block' else 'checkpoint.unblock' end, 'profile', p_user::text, 'Check Point: ' || case when p_blocked then 'block' else 'unblock' end, null, jsonb_build_object('reason', r), 'rpc');
end $f$;

create or replace function public.admin_checkpoint_ok(p_hash text, p_ok boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $f$
declare actor uuid := admin_core.require('users.manage'); r text := nullif(btrim(p_reason), '');
begin
  if p_ok is null or r is null or char_length(r) > 300 then raise exception 'Invalid request' using errcode = '22023'; end if;
  if not exists (select 1 from account_guard.device_signals s where s.device_hash = p_hash) then raise exception 'Phone not found'; end if;
  if p_ok then
    insert into support_private.checkpoint_ok(device_hash, reason, set_by) values (p_hash, r, actor)
    on conflict (device_hash) do update set reason = excluded.reason, set_by = excluded.set_by, set_at = now();
  else
    delete from support_private.checkpoint_ok where device_hash = p_hash;
  end if;
  insert into support_private.checkpoint_events(device_hash, kind, detail, by_user) values (p_hash, case when p_ok then 'ok' else 'unok' end, r, actor);
  perform admin_core.write_audit(actor, case when p_ok then 'checkpoint.ok' else 'checkpoint.unok' end, 'device', left(p_hash, 12), 'Check Point: phone marked ' || case when p_ok then 'OK' else 'not OK' end, null, jsonb_build_object('reason', r), 'rpc');
end $f$;

create or replace function public.admin_checkpoint_suspend(p_hash text, p_on boolean, p_until timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = '' as $f$
declare actor uuid := admin_core.require('users.manage'); r text := nullif(btrim(p_reason), '');
begin
  if p_on is null or r is null or char_length(r) > 300 or p_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid request' using errcode = '22023'; end if;
  if not exists (select 1 from account_guard.device_signals s where s.device_hash = p_hash) then raise exception 'Phone not found'; end if;
  if p_on then
    if p_until is not null and (p_until <= now() or p_until > now() + interval '3 years') then raise exception 'Invalid period' using errcode = '22023'; end if;
    insert into support_private.checkpoint_suspended(device_hash, until, reason, set_by) values (p_hash, p_until, r, actor)
    on conflict (device_hash) do update set until = excluded.until, reason = excluded.reason, set_by = excluded.set_by, set_at = now();
  else
    delete from support_private.checkpoint_suspended where device_hash = p_hash;
  end if;
  insert into support_private.checkpoint_events(device_hash, kind, detail, by_user)
    values (p_hash, case when p_on then 'suspend' else 'unsuspend' end, r || case when p_on and p_until is not null then ' (শেষ: ' || to_char(p_until at time zone 'Asia/Dhaka', 'DD Mon YYYY HH12:MI AM') || ')' else '' end, actor);
  perform admin_core.write_audit(actor, case when p_on then 'checkpoint.suspend' else 'checkpoint.unsuspend' end, 'device', left(p_hash, 12), 'Check Point: new accounts from this phone ' || case when p_on then 'suspended' else 'allowed again' end, null,
    jsonb_build_object('reason', r, 'until', p_until), 'rpc');
end $f$;

create or replace function public.admin_checkpoint_note(p_hash text, p_note text)
returns void language plpgsql security definer set search_path = '' as $f$
declare actor uuid := admin_core.require('users.manage'); r text := nullif(btrim(p_note), '');
begin
  if r is null or char_length(r) > 500 then raise exception 'Invalid request' using errcode = '22023'; end if;
  if not exists (select 1 from account_guard.device_signals s where s.device_hash = p_hash) then raise exception 'Phone not found'; end if;
  insert into support_private.checkpoint_events(device_hash, kind, detail, by_user) values (p_hash, 'note', r, actor);
  perform admin_core.write_audit(actor, 'checkpoint.note', 'device', left(p_hash, 12), 'Check Point: note', null, jsonb_build_object('note', r), 'rpc');
end $f$;

-- Menu access (SQL 73): same menu as Users & Listeners.
insert into admin_core.menu_map (fn, menu, is_write, need_perm) values
  ('admin_checkpoint_list', 'users', false, false),
  ('admin_checkpoint_free', 'users', true, false),
  ('admin_checkpoint_block', 'users', true, false),
  ('admin_checkpoint_ok', 'users', true, false),
  ('admin_checkpoint_note', 'users', true, false),
  ('admin_checkpoint_suspend', 'users', true, false)
on conflict do nothing;

revoke all on function public.admin_checkpoint_list(text, integer), public.admin_checkpoint_free(text, uuid[], boolean, text),
  public.admin_checkpoint_block(text, uuid, boolean, text), public.admin_checkpoint_ok(text, boolean, text), public.admin_checkpoint_note(text, text), public.admin_checkpoint_suspend(text, boolean, timestamptz, text) from public, anon;
grant execute on function public.admin_checkpoint_list(text, integer), public.admin_checkpoint_free(text, uuid[], boolean, text),
  public.admin_checkpoint_block(text, uuid, boolean, text), public.admin_checkpoint_ok(text, boolean, text), public.admin_checkpoint_note(text, text), public.admin_checkpoint_suspend(text, boolean, timestamptz, text) to authenticated;
commit;
