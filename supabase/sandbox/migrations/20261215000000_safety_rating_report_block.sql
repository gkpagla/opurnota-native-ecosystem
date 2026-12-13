-- Safety: session rating, report, user-to-user block, and the admin review queue.
--
-- SANDBOX ONLY. Do not apply to production without GK's explicit approval for this migration.
-- Requires: the live schema, then 20261214000000_admin_foundation.sql (admin_core: permissions + audit log).
-- Optional: supabase/sandbox/v3 (growth.report_details). When present, the V3 report category is also
-- written there, so V3 and this file agree on one category list.
--
-- Additive only. Creates the new schema `safety` and new public.safety_* / public.admin_safety_* RPCs.
-- It does not alter any existing table, column, policy, grant, trigger or function. Reports still go into
-- the live public.reports table through a normal INSERT (same path the live web uses, so the live
-- guard/record triggers still run). Live call, wallet, rate, billing and payout rules are untouched.
--
-- What it does
-- * Rating: after an instant-call session that really connected (cash_dispatches closed, paid_seconds > 0)
--   the Guest can give the Listener 1-5 stars + optional comment, once, within 7 days.
--   Booking sessions plug in later through safety.record_booking_session() when the booking schema lands.
-- * Report: Guest and Listener can report each other with a V3 category. Optional "also block".
-- * Block: either side can block the other. A blocked pair cannot see each other in the new listener
--   list RPC, cannot rate, and the booking engine must call safety.is_blocked_pair() before booking.
--   Instant calls ring every online Listener inside the live cash_start_call(); keeping a blocked
--   Listener out of that ring needs a one-line condition in a live financial RPC, which is NOT done here
--   and needs GK's separate approval (see docs/safety/README.md).
-- * Review queue: repeated reports, low ratings, late / no-show / early-end events are counted over an
--   Admin-set window; anyone over a threshold shows in the admin review queue.
-- * Every admin action needs a reason and writes to the immutable admin_core.audit_log.
-- * No money moves in this file. Everything is taka/paisa.

create schema if not exists safety;
revoke all on schema safety from public, anon, authenticated;

-- Report categories: same list as V3 growth.report_details (sandbox/v3/001_growth_foundation.sql).
create function safety.report_categories() returns text[]
language sql immutable set search_path to '' as $$
  select array['sexual_content', 'harassment', 'blackmail', 'fraud', 'unauthorized_recording', 'illegal_activity', 'other']::text[];
$$;

-- Tables ----------------------------------------------------------------------------------------

create table safety.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on safety.user_blocks (blocked_id);

-- Sessions that can be rated. Instant calls are read straight from public.cash_dispatches;
-- booked sessions are registered here by the booking engine (server side only).
create table safety.booked_sessions (
  session_id uuid primary key,
  guest_id uuid not null references public.profiles(id) on delete cascade,
  listener_id uuid not null references public.profiles(id) on delete cascade,
  connected_seconds integer not null check (connected_seconds >= 0),
  ended_at timestamptz not null
);

create table safety.session_ratings (
  id uuid primary key default gen_random_uuid(),
  session_kind text not null check (session_kind in ('instant', 'booking')),
  session_id uuid not null,
  guest_id uuid not null references public.profiles(id) on delete cascade,
  listener_id uuid not null references public.profiles(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  comment text check (comment is null or char_length(comment) between 1 and 500),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (session_kind, session_id)
);
create index session_ratings_listener_idx on safety.session_ratings (listener_id, created_at desc);

-- Extra detail for a live public.reports row (the live row itself is not changed).
create table safety.report_details (
  report_id uuid primary key references public.reports(id) on delete cascade,
  category text not null,
  details text check (details is null or char_length(details) <= 1000),
  session_kind text check (session_kind in ('instant', 'booking')),
  session_id uuid,
  reporter_role text not null check (reporter_role in ('a', 'b')),
  also_blocked boolean not null default false,
  created_at timestamptz not null default now(),
  check (category = any (safety.report_categories())),
  check ((session_kind is null) = (session_id is null))
);

-- Admin decision per report. Live public.reports.status is left as the live web wrote it.
create table safety.report_reviews (
  report_id uuid primary key references public.reports(id) on delete cascade,
  status text not null check (status in ('reviewing', 'actioned', 'dismissed')),
  note text not null check (char_length(note) between 1 and 500),
  reviewed_by uuid not null,
  reviewed_at timestamptz not null default now()
);

-- Late / no-show / early-end events. Written only by server-side engines (booking), never by apps.
create table safety.conduct_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('listener_late', 'listener_no_show', 'listener_early_end')),
  session_kind text not null check (session_kind in ('instant', 'booking')),
  session_id uuid not null,
  occurred_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text check (void_reason is null or char_length(void_reason) <= 500),
  unique (kind, session_kind, session_id)
);
create index conduct_events_user_idx on safety.conduct_events (user_id, occurred_at desc);

-- Admin-set thresholds for "repeated". Defaults are a starting point, Admin can change them.
create table safety.review_thresholds (
  signal text primary key check (signal in ('reports', 'low_ratings', 'listener_late', 'listener_no_show', 'listener_early_end')),
  min_count integer not null check (min_count between 1 and 100),
  window_days integer not null check (window_days between 1 and 365),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into safety.review_thresholds(signal, min_count, window_days) values
  ('reports', 3, 30),             -- reports from 3 different people in 30 days
  ('low_ratings', 3, 30),         -- 3 ratings of 1-2 stars in 30 days
  ('listener_late', 3, 30),
  ('listener_no_show', 2, 30),
  ('listener_early_end', 3, 30);

-- Users an admin has looked at; they leave the queue until a NEW signal arrives after this time.
create table safety.review_clearances (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  cleared_by uuid not null,
  note text not null check (char_length(note) between 1 and 500),
  cleared_at timestamptz not null default now()
);

alter table safety.user_blocks enable row level security;
alter table safety.booked_sessions enable row level security;
alter table safety.session_ratings enable row level security;
alter table safety.report_details enable row level security;
alter table safety.report_reviews enable row level security;
alter table safety.conduct_events enable row level security;
alter table safety.review_thresholds enable row level security;
alter table safety.review_clearances enable row level security;

-- Helpers ---------------------------------------------------------------------------------------

create function safety.is_blocked_pair(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from safety.user_blocks
    where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)
  );
$$;

create function safety.require_member() returns public.profiles
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles%rowtype;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found or me.role not in ('a', 'b') or support_private.is_blocked(me.id) then
    raise exception 'Account access required' using errcode = '42501';
  end if;
  return me;
end;
$$;

create function safety.require_reason(p_reason text) returns text
language plpgsql immutable set search_path to '' as $$
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  return btrim(p_reason);
end;
$$;

-- Called by the booking engine (server side, never granted to apps) once a booked session ends.
create function safety.record_booking_session(
  p_session_id uuid, p_guest uuid, p_listener uuid, p_connected_seconds integer, p_ended_at timestamptz
) returns void
language sql security definer set search_path to '' as $$
  insert into safety.booked_sessions(session_id, guest_id, listener_id, connected_seconds, ended_at)
  values (p_session_id, p_guest, p_listener, p_connected_seconds, p_ended_at)
  on conflict (session_id) do nothing;
$$;

-- Called by the booking engine when it detects late join, no-show or early end (DECISION-007 / OPEN-02).
create function safety.record_conduct(
  p_user uuid, p_kind text, p_session_kind text, p_session_id uuid, p_occurred_at timestamptz default now()
) returns void
language sql security definer set search_path to '' as $$
  insert into safety.conduct_events(user_id, kind, session_kind, session_id, occurred_at)
  values (p_user, p_kind, p_session_kind, p_session_id, coalesce(p_occurred_at, now()))
  on conflict (kind, session_kind, session_id) do nothing;
$$;

-- Block -----------------------------------------------------------------------------------------

create function public.safety_block_user(p_user uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
begin
  if p_user is null or p_user = me.id
     or not exists (select 1 from public.profiles where id = p_user and role in ('a', 'b')) then
    raise exception 'User not found' using errcode = '22023';
  end if;
  insert into safety.user_blocks(blocker_id, blocked_id) values (me.id, p_user) on conflict do nothing;
end;
$$;

create function public.safety_unblock_user(p_user uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
begin
  delete from safety.user_blocks where blocker_id = me.id and blocked_id = p_user;
end;
$$;

-- Only the people I blocked. Who blocked me is never shown.
create function public.safety_my_blocks() returns table(user_id uuid, nickname text, avatar_url text, blocked_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
begin
  return query
    select p.id, p.nickname, p.avatar_url, b.created_at
    from safety.user_blocks b join public.profiles p on p.id = b.blocked_id
    where b.blocker_id = me.id order by b.created_at desc;
end;
$$;

-- Same rows as live online_listeners_by_media(), minus blocked pairs (either direction).
-- The live function is called, not copied, so live listing rules stay the single source.
create function public.safety_online_listeners_by_media()
returns table(id uuid, nickname text, avatar_url text, is_busy boolean, accepts_audio boolean, accepts_video boolean)
language sql stable security definer set search_path to '' as $$
  select l.* from public.online_listeners_by_media() l
  where not safety.is_blocked_pair(auth.uid(), l.id);
$$;

-- Lets the booking engine and apps check a pair without revealing direction.
create function public.safety_can_interact(p_other uuid) returns boolean
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
begin
  return not safety.is_blocked_pair(me.id, p_other);
end;
$$;

-- Rating ----------------------------------------------------------------------------------------

-- Sessions the Guest can still rate (connected, ended in the last 7 days, not rated, not blocked).
create function public.safety_rateable_sessions()
returns table(session_kind text, session_id uuid, listener_id uuid, listener_nickname text, ended_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
begin
  if me.role <> 'a' then return; end if;
  return query
    select s.kind, s.sid, s.lid, p.nickname, s.ended
    from (
      select 'instant'::text as kind, d.id as sid, d.listener_id as lid, d.closed_at as ended
      from public.cash_dispatches d
      where d.caller_id = me.id and d.state = 'closed' and d.listener_id is not null
        and coalesce(d.paid_seconds, 0) > 0 and d.closed_at > now() - interval '7 days'
      union all
      select 'booking', b.session_id, b.listener_id, b.ended_at
      from safety.booked_sessions b
      where b.guest_id = me.id and b.connected_seconds > 0 and b.ended_at > now() - interval '7 days'
    ) s
    join public.profiles p on p.id = s.lid
    where not exists (select 1 from safety.session_ratings r where r.session_kind = s.kind and r.session_id = s.sid)
      and not safety.is_blocked_pair(me.id, s.lid)
    order by s.ended desc;
end;
$$;

create function public.safety_rate_session(p_session_kind text, p_session_id uuid, p_stars integer, p_comment text default null)
returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
  listener uuid;
  ended timestamptz;
  rating_id uuid;
begin
  if me.role <> 'a' then raise exception 'Only a Guest can rate a session' using errcode = '42501'; end if;
  if p_stars is null or p_stars not between 1 and 5 then raise exception 'Stars must be 1 to 5' using errcode = '22023'; end if;
  if p_session_kind = 'instant' then
    select d.listener_id, d.closed_at into listener, ended from public.cash_dispatches d
    where d.id = p_session_id and d.caller_id = me.id and d.state = 'closed' and coalesce(d.paid_seconds, 0) > 0;
  elsif p_session_kind = 'booking' then
    select b.listener_id, b.ended_at into listener, ended from safety.booked_sessions b
    where b.session_id = p_session_id and b.guest_id = me.id and b.connected_seconds > 0;
  end if;
  if listener is null then raise exception 'Session not found' using errcode = '22023'; end if;
  if ended <= now() - interval '7 days' then raise exception 'Rating window closed' using errcode = '22023'; end if;
  if safety.is_blocked_pair(me.id, listener) then raise exception 'Session not found' using errcode = '22023'; end if;
  insert into safety.session_ratings(session_kind, session_id, guest_id, listener_id, stars, comment)
  values (p_session_kind, p_session_id, me.id, listener, p_stars, nullif(btrim(p_comment), ''))
  on conflict (session_kind, session_id) do nothing
  returning id into rating_id;
  if rating_id is null then raise exception 'Session already rated' using errcode = '23505'; end if;
  return rating_id;
end;
$$;

-- Public summary for a Listener profile. Hidden until 3 ratings so one rating cannot identify a Guest.
create function public.safety_listener_rating(p_listener uuid) returns table(average numeric, total integer)
language sql stable security definer set search_path to '' as $$
  select case when count(*) >= 3 then round(avg(stars)::numeric, 1) end, count(*)::integer
  from safety.session_ratings
  where listener_id = p_listener and not hidden and auth.uid() is not null;
$$;

-- Report ----------------------------------------------------------------------------------------

create function public.safety_report_user(
  p_user uuid, p_category text, p_details text default null,
  p_session_kind text default null, p_session_id uuid default null, p_also_block boolean default false
) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
  target public.profiles%rowtype;
  report_id uuid;
begin
  select * into target from public.profiles where id = p_user;
  if not found or target.id = me.id or target.role not in ('a', 'b') or target.role = me.role then
    -- Guests report Listeners and Listeners report Guests (the people they talk to).
    raise exception 'User not found' using errcode = '22023';
  end if;
  if p_category is null or not (p_category = any (safety.report_categories())) then
    raise exception 'Unknown report category' using errcode = '22023';
  end if;
  if p_category = 'other' and nullif(btrim(p_details), '') is null then
    raise exception 'Details required for other' using errcode = '22023';
  end if;
  if (p_session_kind is null) <> (p_session_id is null) or p_session_kind not in ('instant', 'booking') then
    raise exception 'Session kind and id go together' using errcode = '22023';
  end if;
  if p_session_kind = 'instant' and not exists (
    select 1 from public.cash_dispatches d where d.id = p_session_id
      and ((d.caller_id = me.id and d.listener_id = p_user) or (d.caller_id = p_user and d.listener_id = me.id))
  ) or p_session_kind = 'booking' and not exists (
    select 1 from safety.booked_sessions b where b.session_id = p_session_id
      and ((b.guest_id = me.id and b.listener_id = p_user) or (b.guest_id = p_user and b.listener_id = me.id))
  ) then
    raise exception 'Session not found' using errcode = '22023';
  end if;
  -- One open report per pair per day stops flooding; the earlier one is still in the queue.
  if exists (
    select 1 from public.reports r where r.reporter_id = me.id and r.reported_id = p_user
      and r.created_at > now() - interval '24 hours'
  ) then
    raise exception 'Already reported today' using errcode = '23505';
  end if;
  insert into public.reports(reporter_id, reported_id, reason)
  values (me.id, p_user, left(p_category || coalesce(': ' || nullif(btrim(p_details), ''), ''), 1000))
  returning id into report_id;
  insert into safety.report_details(report_id, category, details, session_kind, session_id, reporter_role, also_blocked)
  values (report_id, p_category, nullif(btrim(p_details), ''), p_session_kind, p_session_id, me.role, coalesce(p_also_block, false));
  if to_regclass('growth.report_details') is not null then
    execute 'insert into growth.report_details(report_id, category) values ($1, $2) on conflict (report_id) do nothing'
      using report_id, p_category;
  end if;
  if coalesce(p_also_block, false) then
    insert into safety.user_blocks(blocker_id, blocked_id) values (me.id, p_user) on conflict do nothing;
  end if;
  return report_id;
end;
$$;

-- Admin: report queue ---------------------------------------------------------------------------

create function public.admin_safety_reports(p_status text default 'open', p_limit integer default 100)
returns table(
  report_id uuid, created_at timestamptz, category text, details text, live_reason text,
  reporter_id uuid, reporter_name text, reporter_role text,
  reported_id uuid, reported_name text, reported_role text,
  session_kind text, session_id uuid, also_blocked boolean,
  reports_against_30d integer, review_status text, review_note text, reviewed_at timestamptz
)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  if p_status not in ('open', 'reviewing', 'actioned', 'dismissed', 'all') then
    raise exception 'Unknown status' using errcode = '22023';
  end if;
  return query
    select r.id, r.created_at, coalesce(d.category, 'other'), d.details, r.reason,
           r.reporter_id, rp.nickname, rp.role, r.reported_id, tp.nickname, tp.role,
           d.session_kind, d.session_id, coalesce(d.also_blocked, false),
           (select count(distinct x.reporter_id)::integer from public.reports x
              where x.reported_id = r.reported_id and x.created_at > now() - interval '30 days'),
           coalesce(v.status, 'open'), v.note, v.reviewed_at
    from public.reports r
    left join safety.report_details d on d.report_id = r.id
    left join safety.report_reviews v on v.report_id = r.id
    left join public.profiles rp on rp.id = r.reporter_id
    left join public.profiles tp on tp.id = r.reported_id
    where p_status = 'all' or coalesce(v.status, 'open') = p_status
    order by r.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

-- Records the admin's decision. Suspension / ban itself stays in the live user tools
-- (admin_set_user_blocked / suspension), which already have their own audit.
create function public.admin_safety_review_report(p_report uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := safety.require_reason(p_reason);
  before jsonb;
begin
  if p_status not in ('reviewing', 'actioned', 'dismissed') then
    raise exception 'Unknown status' using errcode = '22023';
  end if;
  if not exists (select 1 from public.reports where id = p_report) then
    raise exception 'Report not found' using errcode = '22023';
  end if;
  select to_jsonb(v) - 'report_id' into before from safety.report_reviews v where v.report_id = p_report for update;
  insert into safety.report_reviews(report_id, status, note, reviewed_by)
  values (p_report, p_status, why, actor)
  on conflict (report_id) do update set status = excluded.status, note = excluded.note,
    reviewed_by = excluded.reviewed_by, reviewed_at = now();
  perform admin_core.write_audit(actor, 'safety.report_review', 'report', p_report::text, why,
    coalesce(before, jsonb_build_object('status', 'open')), jsonb_build_object('status', p_status), 'rpc');
end;
$$;

-- Admin: review queue (repeated signals) --------------------------------------------------------

create function public.admin_safety_review_queue()
returns table(
  user_id uuid, nickname text, role text,
  reports integer, low_ratings integer, late integer, no_show integer, early_end integer,
  average_rating numeric, total_ratings integer, flagged_signals text[], last_signal_at timestamptz, cleared_at timestamptz
)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return query
  with t as (select signal, min_count, window_days from safety.review_thresholds),
  w as (select signal, now() - make_interval(days => window_days) as since, min_count from t),
  sig as (
    select r.reported_id as uid, 'reports'::text as signal, r.reporter_id::text as who, r.created_at as at
    from public.reports r
    left join safety.report_reviews v on v.report_id = r.id
    where coalesce(v.status, 'open') <> 'dismissed'
    union all
    select s.listener_id, 'low_ratings', s.id::text, s.created_at from safety.session_ratings s where s.stars <= 2
    union all
    select c.user_id, c.kind, c.id::text, c.occurred_at from safety.conduct_events c where c.voided_at is null
  ),
  counted as (
    select sig.uid, sig.signal,
           case when sig.signal = 'reports' then count(distinct sig.who) else count(*) end::integer as n,
           max(sig.at) as last_at
    from sig join w on w.signal = sig.signal
    where sig.at > w.since
    group by sig.uid, sig.signal
  ),
  per_user as (
    select c.uid,
      coalesce(max(c.n) filter (where c.signal = 'reports'), 0) as reports,
      coalesce(max(c.n) filter (where c.signal = 'low_ratings'), 0) as low_ratings,
      coalesce(max(c.n) filter (where c.signal = 'listener_late'), 0) as late,
      coalesce(max(c.n) filter (where c.signal = 'listener_no_show'), 0) as no_show,
      coalesce(max(c.n) filter (where c.signal = 'listener_early_end'), 0) as early_end,
      array_agg(c.signal order by c.signal) filter (where c.n >= w.min_count) as flagged,
      max(c.last_at) as last_at
    from counted c join w on w.signal = c.signal
    group by c.uid
  )
  select u.uid, p.nickname, p.role, u.reports, u.low_ratings, u.late, u.no_show, u.early_end,
         (select round(avg(stars)::numeric, 1) from safety.session_ratings s where s.listener_id = u.uid and not s.hidden),
         (select count(*)::integer from safety.session_ratings s where s.listener_id = u.uid and not s.hidden),
         u.flagged, u.last_at, rc.cleared_at
  from per_user u
  join public.profiles p on p.id = u.uid
  left join safety.review_clearances rc on rc.user_id = u.uid
  where u.flagged is not null and (rc.cleared_at is null or u.last_at > rc.cleared_at)
  order by cardinality(u.flagged) desc, u.last_at desc;
end;
$$;

create function public.admin_safety_clear_review(p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := safety.require_reason(p_reason);
begin
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'User not found' using errcode = '22023';
  end if;
  insert into safety.review_clearances(user_id, cleared_by, note) values (p_user, actor, why)
  on conflict (user_id) do update set cleared_by = actor, note = why, cleared_at = now();
  perform admin_core.write_audit(actor, 'safety.review_clear', 'user', p_user::text, why, null, null, 'rpc');
end;
$$;

create function public.admin_safety_thresholds()
returns table(signal text, min_count integer, window_days integer, updated_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return query select t.signal, t.min_count, t.window_days, t.updated_at from safety.review_thresholds t order by t.signal;
end;
$$;

create function public.admin_safety_set_threshold(p_signal text, p_min_count integer, p_window_days integer, p_reason text)
returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := safety.require_reason(p_reason);
  before jsonb;
begin
  select jsonb_build_object('min_count', min_count, 'window_days', window_days) into before
  from safety.review_thresholds where signal = p_signal for update;
  if before is null then raise exception 'Unknown signal' using errcode = '22023'; end if;
  if p_min_count is null or p_min_count not between 1 and 100 or p_window_days is null or p_window_days not between 1 and 365 then
    raise exception 'Invalid threshold' using errcode = '22023';
  end if;
  update safety.review_thresholds set min_count = p_min_count, window_days = p_window_days, updated_by = actor, updated_at = now()
  where signal = p_signal;
  perform admin_core.write_audit(actor, 'safety.threshold_set', 'safety_threshold', p_signal, why, before,
    jsonb_build_object('min_count', p_min_count, 'window_days', p_window_days), 'rpc');
end;
$$;

-- Ratings detail for one Listener (admin sees comments; the Listener app only sees the summary).
create function public.admin_safety_ratings(p_listener uuid)
returns table(id uuid, stars smallint, comment text, hidden boolean, guest_id uuid, guest_name text, session_kind text, created_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return query
    select r.id, r.stars, r.comment, r.hidden, r.guest_id, p.nickname, r.session_kind, r.created_at
    from safety.session_ratings r left join public.profiles p on p.id = r.guest_id
    where r.listener_id = p_listener order by r.created_at desc limit 200;
end;
$$;

-- Hide an abusive or fake rating from the public average (row is kept).
create function public.admin_safety_set_rating_hidden(p_rating uuid, p_hidden boolean, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := safety.require_reason(p_reason);
  was boolean;
begin
  select hidden into was from safety.session_ratings where id = p_rating for update;
  if was is null then raise exception 'Rating not found' using errcode = '22023'; end if;
  update safety.session_ratings set hidden = coalesce(p_hidden, false) where id = p_rating;
  perform admin_core.write_audit(actor, 'safety.rating_hidden', 'rating', p_rating::text, why,
    jsonb_build_object('hidden', was), jsonb_build_object('hidden', coalesce(p_hidden, false)), 'rpc');
end;
$$;

-- OPEN-07: when Admin reverses a no-show (or late / early-end), the event stops counting.
create function public.admin_safety_void_conduct(p_event bigint, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := safety.require_reason(p_reason);
  ev safety.conduct_events%rowtype;
begin
  select * into ev from safety.conduct_events where id = p_event for update;
  if not found then raise exception 'Event not found' using errcode = '22023'; end if;
  if ev.voided_at is not null then raise exception 'Event already voided' using errcode = '22023'; end if;
  update safety.conduct_events set voided_at = now(), voided_by = actor, void_reason = why where id = p_event;
  perform admin_core.write_audit(actor, 'safety.conduct_void', 'conduct_event', p_event::text, why,
    jsonb_build_object('kind', ev.kind, 'user', ev.user_id), jsonb_build_object('voided', true), 'rpc');
end;
$$;

create function public.admin_safety_conduct(p_user uuid)
returns table(id bigint, kind text, session_kind text, session_id uuid, occurred_at timestamptz, voided_at timestamptz, void_reason text)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return query
    select c.id, c.kind, c.session_kind, c.session_id, c.occurred_at, c.voided_at, c.void_reason
    from safety.conduct_events c where c.user_id = p_user order by c.occurred_at desc limit 200;
end;
$$;

-- Grants ----------------------------------------------------------------------------------------

revoke all on all tables in schema safety from public, anon, authenticated;
revoke all on all functions in schema safety from public, anon, authenticated;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.safety_block_user(uuid)', 'public.safety_unblock_user(uuid)', 'public.safety_my_blocks()',
    'public.safety_online_listeners_by_media()', 'public.safety_can_interact(uuid)',
    'public.safety_rateable_sessions()', 'public.safety_rate_session(text, uuid, integer, text)',
    'public.safety_listener_rating(uuid)',
    'public.safety_report_user(uuid, text, text, text, uuid, boolean)',
    'public.admin_safety_reports(text, integer)', 'public.admin_safety_review_report(uuid, text, text)',
    'public.admin_safety_review_queue()', 'public.admin_safety_clear_review(uuid, text)',
    'public.admin_safety_thresholds()', 'public.admin_safety_set_threshold(text, integer, integer, text)',
    'public.admin_safety_ratings(uuid)', 'public.admin_safety_set_rating_hidden(uuid, boolean, text)',
    'public.admin_safety_void_conduct(bigint, text)', 'public.admin_safety_conduct(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
