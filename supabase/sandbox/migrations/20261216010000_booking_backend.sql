-- Booking Slots v1 backend: listener slots, guest bookings, session presence, settlement, no-show penalty,
-- penalty due + recovery from future earnings, Admin cancel / no-show review / technical refund, event log.
--
-- SANDBOX ONLY. Do not apply to staging or production without GK's explicit approval for this migration.
-- Additive only: new schemas `booking` (data) and `booking_private` (helpers) plus new public.booking_* and
-- public.admin_booking_* RPCs. No existing table, constraint, policy, grant or function is changed.
-- Live wallet, finish_call (cash_close), top-up and payout logic are untouched. Money moves only through the
-- existing support_private.cash_post(), with existing ledger kinds, so every wallet still equals its ledger.
-- All amounts are integer paisa (100 paisa = ৳1). No coin anywhere.
--
-- Rules: TASKS/booking-slots-v1-decisions.md (approved BOOKING-DECISION-001..012, BOOKING-OPEN-02/03/07) and
-- packages/shared-core/src/booking.ts. The SQL below is the authority and mirrors those pure functions;
-- tests/sandbox-e2e/journeys/04-booking.mjs checks every DB settlement against settleBooking().
--
-- Gate: every Guest/Listener RPC requires the server flag calls.scheduled_bookings (growth.feature_flags,
-- locked OFF). While it is off, nothing here can be used by the apps. Admin RPCs work regardless.
--
-- Ledger contract (shared with the admin finance reports thread):
--   reserve / extension      Guest   'charge'     negative
--   refund (settle, cancel,  Guest   'refund'     positive
--     technical refund)
--   listener pay             Listener 'earning'   positive (actual connected seconds)
--   platform share           NULL    'platform'   charge - earning
--   penalty / due recovery /  Listener 'adjustment' (+ opposite 'platform' row, same source)
--     OPEN-07 reversal
-- Every ledger source uuid is recorded in booking.money_events.

create schema if not exists booking;
create schema if not exists booking_private;
revoke all on schema booking from public, anon, authenticated;
revoke all on schema booking_private from public, anon, authenticated;

-- Tables -----------------------------------------------------------------------------------------

create table booking.slots (
  id uuid primary key default gen_random_uuid(),
  listener_id uuid not null references public.profiles(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  max_minutes integer not null check (max_minutes >= 10),
  mode text not null check (mode in ('audio', 'audio_video')),
  cancelled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index booking_slots_listener on booking.slots(listener_id, starts_at);
create index booking_slots_open on booking.slots(ends_at) where not cancelled;

create table booking.bookings (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references booking.slots(id),
  guest_id uuid not null references public.profiles(id),
  listener_id uuid not null references public.profiles(id),
  media text not null check (media in ('audio', 'video')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  customer_paisa integer not null check (customer_paisa > 0),
  listener_paisa integer not null check (listener_paisa >= 0),
  reserved_paisa bigint not null check (reserved_paisa > 0),
  extensions integer not null default 0 check (extensions >= 0),
  status text not null default 'confirmed'
    check (status in ('confirmed', 'active', 'completed', 'cancelled', 'listener_no_show', 'both_no_show')),
  guest_joined_at timestamptz,
  listener_joined_at timestamptz,
  guest_seen_at timestamptz,
  listener_seen_at timestamptz,
  connected_ms bigint not null default 0 check (connected_ms >= 0),
  accrued_until timestamptz,
  ended_at timestamptz,
  end_cause text check (end_cause in ('time_up_or_guest', 'listener_or_system')),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (guest_id <> listener_id)
);
create index booking_bookings_listener on booking.bookings(listener_id, starts_at);
create index booking_bookings_guest on booking.bookings(guest_id, starts_at);
create index booking_bookings_open on booking.bookings(ends_at) where status in ('confirmed', 'active');

create table booking.settlements (
  booking_id uuid primary key references booking.bookings(id),
  listener_id uuid not null,
  guest_id uuid not null,
  outcome text not null check (outcome in ('completed', 'listener_no_show', 'both_no_show')),
  end_cause text,
  connected_seconds integer not null,
  listener_late_seconds integer not null,
  refunded_early_end_seconds integer not null,
  chargeable_seconds integer not null,
  guest_charge_paisa bigint not null,
  guest_refund_paisa bigint not null,
  listener_earning_paisa bigint not null,
  listener_penalty_paisa bigint not null,
  platform_paisa bigint not null,
  listener_ended_early boolean not null,
  penalty_debit_paisa bigint not null default 0,
  penalty_due_paisa bigint not null default 0,
  due_recovered_paisa bigint not null default 0,
  technical_loss_seconds integer not null default 0,
  technical_refund_paisa bigint not null default 0,
  review text not null default 'none' check (review in ('none', 'pending', 'confirmed', 'reversed')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_reason text,
  settled_at timestamptz not null
);
create index booking_settlements_review on booking.settlements(review) where review = 'pending';
create index booking_settlements_listener on booking.settlements(listener_id, settled_at);

-- Unpaid part of a no-show penalty. Recovered from ALL future listener earnings (DECISION-002).
create table booking.dues (
  id uuid primary key default gen_random_uuid(),
  listener_id uuid not null references public.profiles(id),
  booking_id uuid not null unique references booking.bookings(id),
  original_paisa bigint not null check (original_paisa > 0),
  -- Live ledger high-water mark when the due arose: only earnings after it are used for recovery.
  after_ledger_id bigint not null default 0,
  remaining_paisa bigint not null check (remaining_paisa >= 0),
  status text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  check (remaining_paisa <= original_paisa)
);
create index booking_dues_open on booking.dues(listener_id, created_at) where status = 'open';

create table booking.due_recoveries (
  id bigint generated always as identity primary key,
  due_id uuid not null references booking.dues(id),
  listener_id uuid not null,
  paisa bigint not null check (paisa > 0),
  origin text not null check (origin in ('booking', 'instant')),
  -- booking id (origin booking) or live cash_ledger id (origin instant) the earning came from
  origin_ref text not null,
  ledger_source uuid not null,
  returned boolean not null default false,
  created_at timestamptz not null default now()
);
create index booking_due_recoveries_due on booking.due_recoveries(due_id);

-- Live instant-call earnings already looked at by the due sweep (so each is used once).
create table booking.earning_scan (
  ledger_id bigint primary key,
  listener_id uuid not null,
  recovered_paisa bigint not null,
  scanned_at timestamptz not null default now()
);

-- Every live ledger posting made by this feature.
create table booking.money_events (
  source uuid not null,
  booking_id uuid references booking.bookings(id),
  purpose text not null check (purpose in ('reserve', 'extend', 'refund', 'cancel_refund', 'technical_refund',
                                           'earning', 'platform', 'penalty', 'due_recovery', 'reversal')),
  user_id uuid,
  ledger_kind text not null,
  paisa bigint not null,
  created_at timestamptz not null default now(),
  primary key (source, ledger_kind)
);
create index booking_money_events_booking on booking.money_events(booking_id);

-- Append-only event log shown in the Admin booking screen. Admin actions also go to admin_core.audit_log.
create table booking.events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  action text not null,
  target_id uuid,
  reason text not null default ''
);
create index booking_events_at on booking.events(at desc, id desc);

create function booking_private.block_change() returns trigger
language plpgsql set search_path to '' as $$
begin
  raise exception 'Booking event log is append-only' using errcode = '42501';
end;
$$;
create trigger booking_events_append_only before update or delete on booking.events
  for each row execute function booking_private.block_change();
create trigger booking_events_no_truncate before truncate on booking.events
  for each statement execute function booking_private.block_change();

alter table booking.slots enable row level security;
alter table booking.bookings enable row level security;
alter table booking.settlements enable row level security;
alter table booking.dues enable row level security;
alter table booking.due_recoveries enable row level security;
alter table booking.earning_scan enable row level security;
alter table booking.money_events enable row level security;
alter table booking.events enable row level security;
-- No policies: apps and admin read and write only through the SECURITY DEFINER RPCs below.

-- Constants and helpers ---------------------------------------------------------------------------

create function booking_private.rules() returns jsonb
language sql immutable set search_path to '' as $$
  select jsonb_build_object(
    'minBookingMinutes', 10, 'bufferSeconds', 60, 'endingWarningSeconds', 120, 'extensionMinutes', 10,
    'listenerNoShowSeconds', 300, 'noShowPenaltyPercent', 10, 'joinEarlySeconds', 120, 'heartbeatGraceSeconds', 20);
$$;

-- Server clock. One place so the sandbox tests can drive time; production uses the real clock.
create function booking_private.now() returns timestamptz
language sql volatile set search_path to '' as $$ select clock_timestamp() $$;

create function booking_private.ms(p timestamptz) returns bigint
language sql immutable set search_path to '' as $$ select (extract(epoch from p) * 1000)::bigint $$;

create function booking_private.secs(p interval) returns bigint
language sql immutable set search_path to '' as $$ select floor(extract(epoch from p))::bigint $$;

create function booking_private.half_up(p_num bigint, p_den bigint) returns bigint
language sql immutable set search_path to '' as $$ select (2 * p_num + p_den) / (2 * p_den) $$;

create function booking_private.log(p_actor uuid, p_action text, p_target uuid, p_reason text default '') returns void
language sql security definer set search_path to '' as $$
  insert into booking.events(at, actor_id, action, target_id, reason)
  values (booking_private.now(), p_actor, p_action, p_target, coalesce(p_reason, ''));
$$;

-- Post to the live ledger through the existing cash_post and remember the source.
create function booking_private.post(p_user uuid, p_kind text, p_paisa bigint, p_booking uuid, p_purpose text,
                                     p_note text, p_source uuid default null) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  src uuid := coalesce(p_source, gen_random_uuid());
begin
  if p_paisa = 0 then return src; end if;
  perform support_private.cash_post(p_user, p_kind, p_paisa, src, p_note);
  insert into booking.money_events(source, booking_id, purpose, user_id, ledger_kind, paisa)
    values (src, p_booking, p_purpose, p_user, p_kind, p_paisa);
  return src;
end;
$$;

-- Signed-in member with the given role, not blocked, booking flag ON for them.
create function booking_private.member(p_role text) returns uuid
language plpgsql stable security definer set search_path to '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from public.profiles where id = uid and role = p_role) then
    raise exception '%', case p_role when 'a' then 'Guest account required' else 'Listener account required' end
      using errcode = '42501';
  end if;
  if support_private.is_blocked(uid) then
    raise exception 'Account blocked' using errcode = '42501';
  end if;
  if to_regprocedure('growth.flag_on(text,uuid)') is null or not growth.flag_on('calls.scheduled_bookings', uid) then
    raise exception 'feature_off:calls.scheduled_bookings' using errcode = '42501';
  end if;
  return uid;
end;
$$;

-- Either party of a booking (Guest or Listener), not blocked, flag ON.
create function booking_private.party(p_booking uuid) returns text
language plpgsql stable security definer set search_path to '' as $$
declare
  uid uuid := auth.uid();
  b booking.bookings%rowtype;
begin
  select * into b from booking.bookings where id = p_booking;
  if not found or uid is null or uid not in (b.guest_id, b.listener_id) then
    raise exception 'Booking not found' using errcode = '22023';
  end if;
  perform booking_private.member(case when uid = b.guest_id then 'a' else 'b' end);
  return case when uid = b.guest_id then 'guest' else 'listener' end;
end;
$$;

-- Admin permission. Uses bookings.read / bookings.manage from the admin operations migration (PR 14) when it is
-- present. Before that, only full-access admins (no staff role row, or the owner role) may act.
create function booking_private.require_admin(p_permission text) returns uuid
language plpgsql stable security definer set search_path to '' as $$
begin
  if p_permission = any(admin_core.role_permissions('owner')) then
    return admin_core.require(p_permission);
  end if;
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if exists (select 1 from admin_core.staff_roles where user_id = auth.uid() and not ('owner' = any(roles))) then
    raise exception 'Permission % required', p_permission using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

create function booking_private.blocked_pair(p_a uuid, p_b uuid) returns boolean
language plpgsql stable security definer set search_path to '' as $$
begin
  if to_regprocedure('safety.is_blocked_pair(uuid,uuid)') is null then return false; end if;
  return safety.is_blocked_pair(p_a, p_b);
end;
$$;

create function booking_private.safety_conduct(p_listener uuid, p_kind text, p_booking uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if to_regprocedure('safety.record_conduct(uuid,text,text,uuid,timestamptz)') is not null then
    perform safety.record_conduct(p_listener, p_kind, 'booking', p_booking, p_at);
  end if;
end;
$$;

create function booking_private.slot_json(s booking.slots) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('id', s.id, 'listenerId', s.listener_id, 'startsAt', booking_private.ms(s.starts_at),
    'endsAt', booking_private.ms(s.ends_at), 'maxDurationMinutes', s.max_minutes, 'mode', s.mode, 'cancelled', s.cancelled);
$$;

create function booking_private.booking_json(b booking.bookings) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('id', b.id, 'slotId', b.slot_id, 'guestId', b.guest_id, 'listenerId', b.listener_id,
    'media', b.media, 'startsAt', booking_private.ms(b.starts_at), 'endsAt', booking_private.ms(b.ends_at),
    'customerPaisa', b.customer_paisa, 'listenerPaisa', b.listener_paisa, 'reservedPaisa', b.reserved_paisa,
    'extensions', b.extensions, 'status', b.status);
$$;

create function booking_private.settlement_json(s booking.settlements) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('bookingId', s.booking_id, 'listenerId', s.listener_id, 'guestId', s.guest_id,
    'outcome', s.outcome, 'guestChargePaisa', s.guest_charge_paisa, 'guestRefundPaisa', s.guest_refund_paisa,
    'listenerLateSeconds', s.listener_late_seconds, 'refundedEarlyEndSeconds', s.refunded_early_end_seconds,
    'chargeableSeconds', s.chargeable_seconds, 'connectedSeconds', s.connected_seconds,
    'listenerEarningPaisa', s.listener_earning_paisa, 'listenerPenaltyPaisa', s.listener_penalty_paisa,
    'platformPaisa', s.platform_paisa, 'listenerEndedEarly', s.listener_ended_early,
    'penaltyDebitPaisa', s.penalty_debit_paisa, 'penaltyDuePaisa', s.penalty_due_paisa,
    'dueRecoveredPaisa', s.due_recovered_paisa, 'technicalLossSeconds', s.technical_loss_seconds,
    'technicalRefundPaisa', s.technical_refund_paisa, 'settledAt', booking_private.ms(s.settled_at), 'review', s.review);
$$;

-- Pure settlement arithmetic: same as settleBooking() in packages/shared-core/src/booking.ts.
create function booking_private.compute(
  p_starts timestamptz, p_ends timestamptz, p_reserved bigint, p_customer integer, p_listener integer,
  p_guest_joined timestamptz, p_listener_joined timestamptz, p_ended timestamptz, p_cause text,
  p_connected bigint, p_technical bigint default 0
) returns table(outcome text, guest_charge bigint, guest_refund bigint, late_s bigint, early_s bigint,
                chargeable_s bigint, earning bigint, penalty bigint, platform bigint, ended_early boolean)
language plpgsql immutable set search_path to '' as $$
declare
  total bigint := booking_private.secs(p_ends - p_starts);
  deadline timestamptz := p_starts + interval '300 seconds';
  waiting_from timestamptz;
  stop timestamptz;
  not_charge bigint;
  charge bigint;
  pay bigint;
begin
  if p_listener_joined is null or p_listener_joined >= deadline then
    -- BOOKING-OPEN-03: neither came -> no refund, no pay, 10% penalty to the platform.
    if p_guest_joined is null then
      return query select 'both_no_show'::text, p_reserved, 0::bigint, 0::bigint, 0::bigint, total, 0::bigint,
        booking_private.half_up(p_reserved * 10, 100), p_reserved, false;
      return;
    end if;
    -- Listener absent 5 minutes: full refund, 10% penalty (half-up, DECISION-008).
    return query select 'listener_no_show'::text, 0::bigint, p_reserved, 0::bigint, 0::bigint, 0::bigint, 0::bigint,
      booking_private.half_up(p_reserved * 10, 100), 0::bigint, false;
    return;
  end if;
  -- BOOKING-OPEN-02: listener delay counts from when the guest was ready (never before the start).
  -- Guest never came: no listener-caused waiting at all.
  if p_guest_joined is null then
    late_s := 0;
  else
    waiting_from := greatest(p_starts, p_guest_joined);
    late_s := greatest(0, booking_private.secs(p_listener_joined - waiting_from));
  end if;
  stop := least(coalesce(p_ended, p_ends), p_ends);
  early_s := case when p_cause = 'listener_or_system' then greatest(0, booking_private.secs(p_ends - stop)) else 0 end;
  not_charge := least(total, late_s + early_s + coalesce(p_technical, 0));
  chargeable_s := total - not_charge;
  -- DECISION-006/009/010/012: guest pays started minutes of the chargeable time.
  charge := case when not_charge = 0 then p_reserved
                 else least(p_reserved, ((chargeable_s + 59) / 60) * p_customer) end;
  -- DECISION-005/009: listener paid per actual connected second, ((s x rate) + 30) / 60 like live cash_close.
  pay := (least(p_connected, total) * p_listener + 30) / 60;
  return query select 'completed'::text, charge, p_reserved - charge, late_s, early_s, chargeable_s, pay, 0::bigint,
    charge - pay, (p_cause = 'listener_or_system' and early_s > 0);
end;
$$;

-- Recover open dues (oldest first) from an earning that was just paid. Never more than the wallet holds.
create function booking_private.recover_due(p_listener uuid, p_earning bigint, p_origin text, p_ref text,
                                            p_booking uuid) returns bigint
language plpgsql security definer set search_path to '' as $$
declare
  d booking.dues%rowtype;
  left_paisa bigint;
  take bigint;
  total bigint := 0;
  src uuid;
begin
  -- Lock the wallet row so the balance cannot drop between this read and the debit below.
  select least(p_earning, coalesce((select balance_paisa from public.cash_wallets where user_id = p_listener for update), 0))
    into left_paisa;
  if left_paisa <= 0 then return 0; end if;
  for d in select * from booking.dues where listener_id = p_listener and status = 'open'
           order by created_at, id for update loop
    exit when left_paisa <= 0;
    take := least(left_paisa, d.remaining_paisa);
    src := gen_random_uuid();
    perform booking_private.post(p_listener, 'adjustment', -take, p_booking, 'due_recovery', 'বুকিং জরিমানার বাকি আদায়', src);
    perform booking_private.post(null, 'platform', take, p_booking, 'due_recovery', 'বুকিং জরিমানার বাকি আদায়', src);
    insert into booking.due_recoveries(due_id, listener_id, paisa, origin, origin_ref, ledger_source)
      values (d.id, p_listener, take, p_origin, p_ref, src);
    update booking.dues set remaining_paisa = remaining_paisa - take,
      status = case when remaining_paisa - take = 0 then 'paid' else 'open' end,
      closed_at = case when remaining_paisa - take = 0 then booking_private.now() end
      where id = d.id;
    left_paisa := left_paisa - take;
    total := total + take;
  end loop;
  return total;
end;
$$;

-- Settle one booking (caller holds the row lock). Moves the money and records everything.
create function booking_private.settle(p_booking uuid, p_ended timestamptz, p_cause text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  b booking.bookings%rowtype;
  c record;
  s booking.settlements%rowtype;
  connected bigint;
  bal bigint;
  debit bigint := 0;
  due bigint := 0;
  recovered bigint := 0;
  pen_src uuid;
  t timestamptz := booking_private.now();
begin
  select * into b from booking.bookings where id = p_booking for update;
  if b.status not in ('confirmed', 'active') then
    raise exception 'Booking already settled' using errcode = '22023';
  end if;
  connected := b.connected_ms / 1000;
  select * into c from booking_private.compute(b.starts_at, b.ends_at, b.reserved_paisa, b.customer_paisa, b.listener_paisa,
    b.guest_joined_at, b.listener_joined_at, p_ended, p_cause, connected, 0);

  if c.guest_refund > 0 then
    perform booking_private.post(b.guest_id, 'refund', c.guest_refund, b.id, 'refund', 'বুকিং: ব্যবহার না হওয়া সময়ের টাকা ফেরত', b.id);
  end if;
  if c.earning > 0 then
    perform booking_private.post(b.listener_id, 'earning', c.earning, b.id, 'earning', 'বুকিং সেশন থেকে আয়', b.id);
  end if;
  if c.platform <> 0 then
    perform booking_private.post(null, 'platform', c.platform, b.id, 'platform', 'বুকিং: প্ল্যাটফর্মের অংশ', b.id);
  end if;

  if c.penalty > 0 then
    -- Penalty from the listener balance; what is missing becomes due (DECISION-002).
    select coalesce((select balance_paisa from public.cash_wallets where user_id = b.listener_id for update), 0) into bal;
    debit := least(greatest(bal, 0), c.penalty);
    due := c.penalty - debit;
    pen_src := gen_random_uuid();
    if debit > 0 then
      perform booking_private.post(b.listener_id, 'adjustment', -debit, b.id, 'penalty', 'বুকিং নো-শো জরিমানা (১০%)', pen_src);
      perform booking_private.post(null, 'platform', debit, b.id, 'penalty', 'বুকিং নো-শো জরিমানা (১০%)', pen_src);
    end if;
    if due > 0 then
      insert into booking.dues(listener_id, booking_id, original_paisa, remaining_paisa, after_ledger_id, created_at)
        values (b.listener_id, b.id, due, due, coalesce((select max(id) from public.cash_ledger), 0), t);
    end if;
  elsif c.earning > 0 then
    recovered := booking_private.recover_due(b.listener_id, c.earning, 'booking', b.id::text, b.id);
  end if;

  update booking.bookings set status = c.outcome, ended_at = coalesce(p_ended, least(t, ends_at)), end_cause = p_cause
    where id = b.id;
  insert into booking.settlements(booking_id, listener_id, guest_id, outcome, end_cause, connected_seconds,
      listener_late_seconds, refunded_early_end_seconds, chargeable_seconds, guest_charge_paisa, guest_refund_paisa,
      listener_earning_paisa, listener_penalty_paisa, platform_paisa, listener_ended_early, penalty_debit_paisa,
      penalty_due_paisa, due_recovered_paisa, review, settled_at)
    values (b.id, b.listener_id, b.guest_id, c.outcome, p_cause, least(connected, booking_private.secs(b.ends_at - b.starts_at)),
      c.late_s, c.early_s, c.chargeable_s, c.guest_charge, c.guest_refund, c.earning, c.penalty, c.platform, c.ended_early,
      debit, due, recovered, case when c.penalty > 0 then 'pending' else 'none' end, t)
    returning * into s;

  perform booking_private.log(null, 'booking.settle.' || c.outcome, b.id,
    format('refund %s, earning %s, penalty %s', c.guest_refund, c.earning, c.penalty));

  -- Safety hooks (PR 15), only when that migration is present.
  if c.outcome = 'completed' and to_regprocedure('safety.record_booking_session(uuid,uuid,uuid,integer,timestamptz)') is not null then
    perform safety.record_booking_session(b.id, b.guest_id, b.listener_id, s.connected_seconds::integer,
      coalesce(p_ended, least(t, b.ends_at)));
  end if;
  if c.outcome in ('listener_no_show', 'both_no_show') then
    perform booking_private.safety_conduct(b.listener_id, 'listener_no_show', b.id, t);
  elsif c.late_s > 0 then
    perform booking_private.safety_conduct(b.listener_id, 'listener_late', b.id, b.listener_joined_at);
  end if;
  if c.ended_early then
    perform booking_private.safety_conduct(b.listener_id, 'listener_early_end', b.id, p_ended);
  end if;

  return booking_private.settlement_json(s);
end;
$$;

-- Count connected time: [accrued_until, now] inside the booked window, only while BOTH sides were seen
-- within the grace period. Then record this side's heartbeat.
create function booking_private.touch(p_booking uuid, p_side text) returns booking.bookings
language plpgsql security definer set search_path to '' as $$
declare
  b booking.bookings%rowtype;
  t timestamptz := booking_private.now();
  grace interval := interval '20 seconds';
  from_t timestamptz;
  to_t timestamptz;
begin
  select * into b from booking.bookings where id = p_booking for update;
  if b.guest_seen_at >= t - grace and b.listener_seen_at >= t - grace and b.accrued_until is not null then
    from_t := greatest(b.accrued_until, b.starts_at);
    to_t := least(t, b.ends_at);
    if to_t > from_t then
      b.connected_ms := b.connected_ms + (extract(epoch from to_t - from_t) * 1000)::bigint;
    end if;
  end if;
  b.accrued_until := greatest(coalesce(b.accrued_until, t), t);
  if p_side = 'guest' then b.guest_seen_at := t; else b.listener_seen_at := t; end if;
  update booking.bookings set connected_ms = b.connected_ms, accrued_until = b.accrued_until,
    guest_seen_at = b.guest_seen_at, listener_seen_at = b.listener_seen_at where id = b.id;
  return b;
end;
$$;

-- Settle a booking whose time has come (end reached, or listener no-show with the guest present).
-- Returns the settlement, or null when nothing is due yet.
create function booking_private.settle_if_due(p_booking uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  b booking.bookings%rowtype;
  t timestamptz := booking_private.now();
  grace interval := interval '20 seconds';
begin
  select * into b from booking.bookings where id = p_booking for update;
  if not found or b.status not in ('confirmed', 'active') then return null; end if;
  if t >= b.ends_at then
    -- Both still there at the end: count the last stretch up to the booked end.
    if b.guest_seen_at >= b.ends_at - grace and b.listener_seen_at >= b.ends_at - grace
       and b.accrued_until is not null and b.accrued_until < b.ends_at then
      update booking.bookings set connected_ms = connected_ms
          + (extract(epoch from b.ends_at - greatest(b.accrued_until, b.starts_at)) * 1000)::bigint,
        accrued_until = b.ends_at where id = b.id;
    end if;
    -- Listener dropped off well before the end while the guest stayed: listener/system-caused loss (DECISION-010).
    if b.listener_joined_at is not null and b.guest_seen_at >= b.ends_at - grace
       and b.listener_seen_at < b.ends_at - grace then
      return booking_private.settle(b.id, b.listener_seen_at, 'listener_or_system');
    end if;
    return booking_private.settle(b.id, null, 'time_up_or_guest');
  end if;
  if t >= b.starts_at + interval '300 seconds' and b.listener_joined_at is null and b.guest_joined_at is not null then
    return booking_private.settle(b.id, t, 'time_up_or_guest');
  end if;
  return null;
end;
$$;

-- Listener: slots --------------------------------------------------------------------------------

-- Admin-configured regular rates (DECISION-008). Booking is not possible without them.
create function public.booking_rates() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('media', r.media, 'customerPaisa', r.customer_paisa,
      'listenerPaisa', r.listener_paisa) order by r.media)
    from public.cash_rates r where r.media in ('audio', 'video') and r.customer_paisa > 0), '[]'::jsonb);
end;
$$;

create function public.booking_rules() returns jsonb
language sql immutable security definer set search_path to '' as $$ select booking_private.rules() $$;

create function public.booking_save_slot(p_id uuid, p_starts_at timestamptz, p_ends_at timestamptz,
                                         p_max_minutes integer, p_mode text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := booking_private.member('b');
  t timestamptz := booking_private.now();
  len_min numeric;
  s booking.slots%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('booking:listener:' || uid));
  if p_starts_at is null or p_ends_at is null then raise exception 'Invalid time' using errcode = '22023'; end if;
  if p_starts_at < t then raise exception 'Slot in the past' using errcode = '22023'; end if;
  if p_ends_at <= p_starts_at then raise exception 'End must be after start' using errcode = '22023'; end if;
  len_min := extract(epoch from p_ends_at - p_starts_at) / 60;
  if len_min < 10 then raise exception 'Slot must be at least 10 minutes' using errcode = '22023'; end if;
  if len_min > 24 * 60 then raise exception 'Slot can be at most 24 hours' using errcode = '22023'; end if;
  if p_max_minutes is null or p_max_minutes < 10 then raise exception 'Max duration must be at least 10 minutes' using errcode = '22023'; end if;
  if p_max_minutes > len_min then raise exception 'Max duration longer than slot' using errcode = '22023'; end if;
  if p_mode not in ('audio', 'audio_video') then raise exception 'Invalid mode' using errcode = '22023'; end if;
  if exists (select 1 from booking.slots o where o.listener_id = uid and o.id is distinct from p_id and not o.cancelled
             and o.ends_at > t and p_starts_at < o.ends_at and o.starts_at < p_ends_at) then
    raise exception 'Overlaps another slot' using errcode = '22023';
  end if;
  if p_id is null then
    insert into booking.slots(listener_id, starts_at, ends_at, max_minutes, mode)
      values (uid, p_starts_at, p_ends_at, p_max_minutes, p_mode) returning * into s;
    perform booking_private.log(uid, 'slot.create', s.id);
  else
    select * into s from booking.slots where id = p_id and listener_id = uid for update;
    if not found or s.cancelled then raise exception 'Slot not found' using errcode = '22023'; end if;
    if exists (select 1 from booking.bookings b where b.slot_id = p_id and b.status in ('confirmed', 'active')
               and (b.starts_at < p_starts_at or b.ends_at > p_ends_at)) then
      raise exception 'Booked time would fall outside the slot' using errcode = '22023';
    end if;
    if p_mode = 'audio' and exists (select 1 from booking.bookings b where b.slot_id = p_id
               and b.status in ('confirmed', 'active') and b.media = 'video') then
      raise exception 'Slot has a video booking' using errcode = '22023';
    end if;
    update booking.slots set starts_at = p_starts_at, ends_at = p_ends_at, max_minutes = p_max_minutes,
      mode = p_mode, updated_at = t where id = p_id returning * into s;
    perform booking_private.log(uid, 'slot.update', s.id);
  end if;
  return booking_private.slot_json(s);
end;
$$;

create function public.booking_remove_slot(p_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := booking_private.member('b');
begin
  perform pg_advisory_xact_lock(hashtext('booking:listener:' || uid));
  if not exists (select 1 from booking.slots where id = p_id and listener_id = uid and not cancelled) then
    raise exception 'Slot not found' using errcode = '22023';
  end if;
  if exists (select 1 from booking.bookings where slot_id = p_id and status in ('confirmed', 'active')) then
    raise exception 'Slot has bookings; Admin must cancel them' using errcode = '22023';
  end if;
  if exists (select 1 from booking.bookings where slot_id = p_id) then
    update booking.slots set cancelled = true, updated_at = booking_private.now() where id = p_id;
  else
    delete from booking.slots where id = p_id;
  end if;
  perform booking_private.log(uid, 'slot.delete', p_id);
end;
$$;

-- Browse ------------------------------------------------------------------------------------------

-- Open slots (Guest browse) or the caller's own slots (Listener). Each slot carries the booked
-- windows ("taken") without any guest identity, so the app can compute free windows with the buffer.
create function public.booking_slots(p_listener uuid default null) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  uid uuid := auth.uid();
  me text;
begin
  select role into me from public.profiles where id = uid;
  perform booking_private.member(coalesce(me, 'a'));
  return coalesce((
    select jsonb_agg(booking_private.slot_json(s) || jsonb_build_object(
        'nickname', p.nickname,
        'taken', coalesce((select jsonb_agg(jsonb_build_object('startsAt', booking_private.ms(b.starts_at),
                    'endsAt', booking_private.ms(b.ends_at), 'media', b.media) order by b.starts_at)
                  from booking.bookings b where b.slot_id = s.id and b.status in ('confirmed', 'active')), '[]'::jsonb))
      order by s.starts_at)
    from booking.slots s join public.profiles p on p.id = s.listener_id
    where (p_listener is null or s.listener_id = p_listener)
      and (
        (me = 'b' and s.listener_id = uid and s.ends_at > booking_private.now() - interval '7 days')
        or (s.listener_id <> uid and not s.cancelled and s.ends_at > booking_private.now()
            and not support_private.is_blocked(s.listener_id)
            and not booking_private.blocked_pair(uid, s.listener_id))
      )
  ), '[]'::jsonb);
end;
$$;

create function public.booking_listeners() returns table(id uuid, nickname text)
language plpgsql stable security definer set search_path to '' as $$
declare
  uid uuid := booking_private.member('a');
begin
  return query
    select distinct p.id, p.nickname from booking.slots s join public.profiles p on p.id = s.listener_id
    where not s.cancelled and s.ends_at > booking_private.now() and p.role = 'b'
      and not support_private.is_blocked(p.id) and not booking_private.blocked_pair(uid, p.id)
    order by p.nickname;
end;
$$;

-- The caller's bookings (as Guest or Listener), with the settlement when there is one.
create function public.booking_my_bookings() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  uid uuid := auth.uid();
  me text;
begin
  select role into me from public.profiles where id = uid;
  perform booking_private.member(coalesce(me, 'a'));
  return coalesce((
    select jsonb_agg(booking_private.booking_json(b) || jsonb_build_object(
        'guestJoinedAt', booking_private.ms(b.guest_joined_at), 'listenerJoinedAt', booking_private.ms(b.listener_joined_at),
        'connectedSeconds', b.connected_ms / 1000,
        'otherNickname', (select nickname from public.profiles where id = case when uid = b.guest_id then b.listener_id else b.guest_id end),
        'settlement', (select booking_private.settlement_json(st) from booking.settlements st where st.booking_id = b.id))
      order by b.starts_at)
    from booking.bookings b where b.guest_id = uid or b.listener_id = uid
  ), '[]'::jsonb);
end;
$$;

-- Listener: outstanding penalty due (DECISION-002).
create function public.booking_my_due() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  uid uuid := booking_private.member('b');
begin
  return jsonb_build_object(
    'duePaisa', coalesce((select sum(remaining_paisa) from booking.dues where listener_id = uid and status = 'open'), 0),
    'recoveredPaisa', coalesce((select sum(paisa) from booking.due_recoveries where listener_id = uid and not returned), 0));
end;
$$;

-- Guest: book and reserve --------------------------------------------------------------------------

create function public.booking_book(p_slot uuid, p_starts_at timestamptz, p_minutes integer, p_media text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := booking_private.member('a');
  t timestamptz := booking_private.now();
  s booking.slots%rowtype;
  r public.cash_rates%rowtype;
  ends timestamptz;
  price bigint;
  b booking.bookings%rowtype;
begin
  select * into s from booking.slots where id = p_slot;
  if not found then raise exception 'Slot not found' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('booking:listener:' || s.listener_id));
  perform pg_advisory_xact_lock(hashtext('booking:guest:' || uid));
  select * into s from booking.slots where id = p_slot;
  if support_private.is_blocked(s.listener_id) or booking_private.blocked_pair(uid, s.listener_id) then
    raise exception 'Slot not found' using errcode = '22023';
  end if;
  if p_minutes is null or p_minutes < 10 then raise exception 'Minimum booking is 10 minutes' using errcode = '22023'; end if;
  if p_minutes > s.max_minutes then raise exception 'Longer than this slot allows' using errcode = '22023'; end if;
  if s.cancelled then raise exception 'Slot cancelled' using errcode = '22023'; end if;
  if p_media not in ('audio', 'video') then raise exception 'Invalid media' using errcode = '22023'; end if;
  if p_media = 'video' and s.mode <> 'audio_video' then raise exception 'Audio only slot' using errcode = '22023'; end if;
  select * into r from public.cash_rates where media = p_media;
  if not found or r.customer_paisa <= 0 then raise exception 'Rate not set' using errcode = '22023'; end if;
  if p_starts_at < t + interval '1 minute' then raise exception 'Start at least 1 minute from now' using errcode = '22023'; end if;
  ends := p_starts_at + make_interval(mins => p_minutes);
  if p_starts_at < s.starts_at or ends > s.ends_at then raise exception 'Outside the listener free time' using errcode = '22023'; end if;
  if exists (select 1 from booking.bookings o where o.listener_id = s.listener_id and o.status in ('confirmed', 'active')
             and p_starts_at < o.ends_at + interval '60 seconds' and o.starts_at < ends + interval '60 seconds') then
    raise exception 'Listener has another booking' using errcode = '22023';
  end if;
  if exists (select 1 from booking.bookings o where o.guest_id = uid and o.status in ('confirmed', 'active')
             and p_starts_at < o.ends_at and o.starts_at < ends) then
    raise exception 'You have another booking' using errcode = '22023';
  end if;
  price := p_minutes::bigint * r.customer_paisa;
  if coalesce((select balance_paisa from public.cash_wallets where user_id = uid), 0) < price then
    raise exception 'Insufficient balance' using errcode = '22023';
  end if;
  insert into booking.bookings(slot_id, guest_id, listener_id, media, starts_at, ends_at, customer_paisa, listener_paisa,
      reserved_paisa, created_at)
    values (s.id, uid, s.listener_id, p_media, p_starts_at, ends, r.customer_paisa, r.listener_paisa, price, t)
    returning * into b;
  perform booking_private.post(uid, 'charge', -price, b.id, 'reserve', 'বুকিং: সেশনের টাকা সংরক্ষিত', b.id);
  perform booking_private.log(uid, 'booking.create', b.id, format('reserved %s', price));
  return booking_private.booking_json(b);
end;
$$;

-- Guest: +10 minutes, only in the last 2 minutes, only inside the slot, never over another booking.
create function public.booking_extend(p_booking uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := booking_private.member('a');
  t timestamptz := booking_private.now();
  b booking.bookings%rowtype;
  s booking.slots%rowtype;
  new_end timestamptz;
  price bigint;
begin
  select * into b from booking.bookings where id = p_booking;
  if not found or b.guest_id <> uid then raise exception 'Booking not found' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('booking:listener:' || b.listener_id));
  perform pg_advisory_xact_lock(hashtext('booking:guest:' || uid));
  select * into b from booking.bookings where id = p_booking for update;
  if b.status not in ('confirmed', 'active') then raise exception 'Session not running' using errcode = '22023'; end if;
  if b.ends_at - t <= interval '0' or b.ends_at - t > interval '120 seconds' then
    raise exception 'Extension only in the last 2 minutes' using errcode = '22023';
  end if;
  new_end := b.ends_at + interval '10 minutes';
  select * into s from booking.slots where id = b.slot_id;
  if s.cancelled or new_end > s.ends_at then raise exception 'Listener free time is over' using errcode = '22023'; end if;
  if exists (select 1 from booking.bookings o where o.listener_id = b.listener_id and o.id <> b.id
             and o.status in ('confirmed', 'active')
             and b.ends_at < o.ends_at + interval '60 seconds' and o.starts_at < new_end + interval '60 seconds') then
    raise exception 'Listener has the next booking' using errcode = '22023';
  end if;
  price := 10::bigint * b.customer_paisa;
  if coalesce((select balance_paisa from public.cash_wallets where user_id = uid), 0) < price then
    raise exception 'Insufficient balance' using errcode = '22023';
  end if;
  perform booking_private.post(uid, 'charge', -price, b.id, 'extend', 'বুকিং: ১০ মিনিট বাড়ানো');
  update booking.bookings set ends_at = new_end, reserved_paisa = reserved_paisa + price, extensions = extensions + 1
    where id = b.id returning * into b;
  perform booking_private.log(uid, 'booking.extend', b.id, format('+10 min, reserved %s', price));
  return booking_private.booking_json(b);
end;
$$;

-- Session ---------------------------------------------------------------------------------------------

-- Join (first call) and heartbeat (every ~10 s while in the session). Server time is the only clock.
-- Returns the booking plus a settlement when this call settled it (e.g. listener no-show reached).
create function public.booking_heartbeat(p_booking uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  side text := booking_private.party(p_booking);
  t timestamptz := booking_private.now();
  b booking.bookings%rowtype;
  settled jsonb;
begin
  select * into b from booking.bookings where id = p_booking for update;
  if b.status in ('confirmed', 'active') and t < b.ends_at then
    if t < b.starts_at - interval '120 seconds' then
      raise exception 'Session not open yet' using errcode = '22023';
    end if;
    if side = 'listener' and b.listener_joined_at is null and t >= b.starts_at + interval '300 seconds' then
      raise exception 'No-show deadline passed' using errcode = '22023';
    end if;
    b := booking_private.touch(p_booking, side);
    if side = 'guest' and b.guest_joined_at is null then
      update booking.bookings set guest_joined_at = greatest(t, b.starts_at), status = 'active' where id = p_booking;
      perform booking_private.log(auth.uid(), 'booking.join.guest', p_booking);
    elsif side = 'listener' and b.listener_joined_at is null then
      update booking.bookings set listener_joined_at = greatest(t, b.starts_at), status = 'active' where id = p_booking;
      perform booking_private.log(auth.uid(), 'booking.join.listener', p_booking);
    end if;
  end if;
  settled := booking_private.settle_if_due(p_booking);
  select * into b from booking.bookings where id = p_booking;
  return booking_private.booking_json(b) || jsonb_build_object('connectedSeconds', b.connected_ms / 1000,
    'serverNow', booking_private.ms(t), 'settlement', settled);
end;
$$;

-- A party ends the session now. Listener ending early = listener-caused (refund unused, no automatic
-- penalty, counted for review: DECISION-007). Guest ending early = guest-caused (no refund: DECISION-010).
create function public.booking_end(p_booking uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  side text := booking_private.party(p_booking);
  t timestamptz := booking_private.now();
  b booking.bookings%rowtype;
  settled jsonb;
begin
  select * into b from booking.bookings where id = p_booking for update;
  settled := booking_private.settle_if_due(p_booking);
  if settled is not null then return settled; end if;
  if b.status not in ('confirmed', 'active') then raise exception 'Booking already settled' using errcode = '22023'; end if;
  if t < b.starts_at then raise exception 'Session has not started' using errcode = '22023'; end if;
  if (side = 'guest' and b.guest_joined_at is null) or (side = 'listener' and b.listener_joined_at is null) then
    raise exception 'Join the session first' using errcode = '22023';
  end if;
  perform booking_private.touch(p_booking, side);
  perform booking_private.log(auth.uid(), 'booking.end.' || side, p_booking);
  return booking_private.settle(p_booking, t, case when side = 'listener' then 'listener_or_system' else 'time_up_or_guest' end);
end;
$$;

-- Either party may ask the server to settle a booking whose time has come (app countdown reached 0).
create function public.booking_tick(p_booking uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  perform booking_private.party(p_booking);
  return booking_private.settle_if_due(p_booking);
end;
$$;

-- Scheduler (service role, e.g. pg_cron / Edge Function every minute) or Admin: settle everything due,
-- and recover open dues from new instant-call earnings (DECISION-002: all future earnings, finish_call unchanged).
create function public.booking_sweep() returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  settled integer := 0;
  failed integer := 0;
  recovered bigint := 0;
  id_ uuid;
  e record;
  got bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    perform booking_private.require_admin('bookings.manage');
  end if;
  perform pg_advisory_xact_lock(hashtext('booking:sweep'));
  for id_ in select b.id from booking.bookings b where b.status in ('confirmed', 'active')
             and (b.ends_at <= booking_private.now()
                  or (b.starts_at + interval '300 seconds' <= booking_private.now() and b.listener_joined_at is null
                      and b.guest_joined_at is not null))
             order by b.ends_at loop
    -- One failing booking must not stop the others: its own work rolls back, the sweep goes on.
    begin
      if booking_private.settle_if_due(id_) is not null then settled := settled + 1; end if;
    exception when others then
      failed := failed + 1;
      raise warning 'booking_sweep: booking % not settled: %', id_, sqlerrm;
    end;
  end loop;
  for e in select l.id, l.user_id, l.paisa from public.cash_ledger l
           where l.kind = 'earning' and l.paisa > 0
             and exists (select 1 from booking.dues d where d.listener_id = l.user_id and d.status = 'open'
                         and d.after_ledger_id < l.id)
             and not exists (select 1 from booking.earning_scan s where s.ledger_id = l.id)
             and not exists (select 1 from booking.money_events m where m.source = l.source and m.purpose = 'earning')
           order by l.id loop
    got := booking_private.recover_due(e.user_id, e.paisa, 'instant', e.id::text, null);
    insert into booking.earning_scan(ledger_id, listener_id, recovered_paisa) values (e.id, e.user_id, got);
    recovered := recovered + got;
  end loop;
  return jsonb_build_object('settled', settled, 'failed', failed, 'recoveredPaisa', recovered);
end;
$$;

-- Admin ------------------------------------------------------------------------------------------------
-- Contract expected by apps/admin-web/src/lib/bookings.ts (PR 14).

create function public.admin_booking_overview() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  since timestamptz := booking_private.now() - interval '60 days';
begin
  perform booking_private.require_admin('bookings.read');
  return jsonb_build_object(
    'slots', coalesce((select jsonb_agg(booking_private.slot_json(s) order by s.starts_at desc)
               from booking.slots s where s.ends_at >= since), '[]'::jsonb),
    'bookings', coalesce((select jsonb_agg(booking_private.booking_json(b) order by b.starts_at desc)
               from booking.bookings b where b.ends_at >= since or b.status in ('confirmed', 'active')), '[]'::jsonb),
    'settlements', coalesce((select jsonb_agg(booking_private.settlement_json(st) order by st.settled_at desc)
               from booking.settlements st where st.settled_at >= since or st.review = 'pending'), '[]'::jsonb),
    'dues', coalesce((select jsonb_object_agg(listener_id, paisa) from (
               select listener_id, sum(remaining_paisa) as paisa from booking.dues where status = 'open'
               group by listener_id) d), '{}'::jsonb),
    'earlyEnds', coalesce((select jsonb_object_agg(listener_id, n) from (
               select listener_id, count(*) as n from booking.settlements where listener_ended_early
               group by listener_id) e), '{}'::jsonb),
    'audit', coalesce((select jsonb_agg(jsonb_build_object('at', booking_private.ms(ev.at),
               'actor', coalesce(ev.actor_id::text, 'system'), 'action', ev.action, 'target', ev.target_id,
               'reason', ev.reason) order by ev.at desc, ev.id desc)
               from (select * from booking.events order by at desc, id desc limit 300) ev), '[]'::jsonb),
    'names', coalesce((select jsonb_object_agg(p.id, p.nickname) from public.profiles p where p.id in (
               select listener_id from booking.slots where ends_at >= since
               union select guest_id from booking.bookings where ends_at >= since
               union select listener_id from booking.dues where status = 'open')), '{}'::jsonb),
    'recoveries', coalesce((select jsonb_agg(jsonb_build_object('listenerId', r.listener_id, 'paisa', r.paisa,
               'origin', r.origin, 'bookingId', d.booking_id, 'returned', r.returned,
               'at', booking_private.ms(r.created_at)) order by r.created_at desc)
               from booking.due_recoveries r join booking.dues d on d.id = r.due_id
               where r.created_at >= since), '[]'::jsonb)
  );
end;
$$;

-- DECISION-001: only Admin cancels a confirmed booking, with a reason, full refund.
create function public.admin_booking_cancel(p_booking uuid, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := booking_private.require_admin('bookings.manage');
  why text := nullif(btrim(p_reason), '');
  b booking.bookings%rowtype;
begin
  if why is null or char_length(why) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  select * into b from booking.bookings where id = p_booking for update;
  if not found or b.status not in ('confirmed', 'active') or b.ends_at <= booking_private.now() then
    raise exception 'Booking cannot be cancelled' using errcode = '22023';
  end if;
  perform booking_private.post(b.guest_id, 'refund', b.reserved_paisa, b.id, 'cancel_refund', 'বুকিং বাতিল (অ্যাডমিন): পুরো টাকা ফেরত', b.id);
  update booking.bookings set status = 'cancelled', ended_at = booking_private.now() where id = b.id;
  perform booking_private.log(actor, 'booking.admin_cancel', b.id, why);
  perform admin_core.write_audit(actor, 'booking.admin_cancel', 'booking', b.id::text, why,
    jsonb_build_object('status', b.status, 'reservedPaisa', b.reserved_paisa),
    jsonb_build_object('status', 'cancelled', 'refundPaisa', b.reserved_paisa), 'rpc');
end;
$$;

-- No-show review. BOOKING-OPEN-07: reverse = deducted penalty returned (incl. any part already recovered
-- from later earnings), unpaid due cancelled, guest refund stays. Reason + audit mandatory.
create function public.admin_booking_review_no_show(p_booking uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := booking_private.require_admin('bookings.manage');
  why text := nullif(btrim(p_reason), '');
  st booking.settlements%rowtype;
  d booking.dues%rowtype;
  give_back bigint := 0;
  cancelled_due bigint := 0;
  src uuid;
begin
  if why is null or char_length(why) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  if p_decision not in ('confirm', 'reverse') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  select * into st from booking.settlements where booking_id = p_booking and review = 'pending' for update;
  if not found then raise exception 'No pending no-show' using errcode = '22023'; end if;
  if p_decision = 'reverse' then
    select * into d from booking.dues where booking_id = p_booking for update;
    give_back := st.penalty_debit_paisa;
    if found then
      give_back := give_back + coalesce((select sum(paisa) from booking.due_recoveries where due_id = d.id and not returned), 0);
      cancelled_due := d.remaining_paisa;
      update booking.due_recoveries set returned = true where due_id = d.id and not returned;
      update booking.dues set remaining_paisa = 0, status = 'cancelled', closed_at = booking_private.now() where id = d.id;
    end if;
    if give_back > 0 then
      src := gen_random_uuid();
      perform booking_private.post(st.listener_id, 'adjustment', give_back, p_booking, 'reversal', 'বুকিং নো-শো বাতিল: জরিমানা ফেরত', src);
      perform booking_private.post(null, 'platform', -give_back, p_booking, 'reversal', 'বুকিং নো-শো বাতিল: জরিমানা ফেরত', src);
    end if;
    if to_regclass('safety.conduct_events') is not null then
      execute 'update safety.conduct_events set voided_at = now(), voided_by = $1, void_reason = $2
               where kind = ''listener_no_show'' and session_kind = ''booking'' and session_id = $3 and voided_at is null'
        using actor, why, p_booking;
    end if;
  end if;
  update booking.settlements set review = case when p_decision = 'confirm' then 'confirmed' else 'reversed' end,
    reviewed_by = actor, reviewed_at = booking_private.now(), review_reason = why where booking_id = p_booking;
  perform booking_private.log(actor, 'booking.no_show_' || p_decision, p_booking, why);
  perform admin_core.write_audit(actor, 'booking.no_show_' || p_decision, 'booking', p_booking::text, why,
    jsonb_build_object('review', 'pending', 'penaltyPaisa', st.listener_penalty_paisa),
    jsonb_build_object('review', case when p_decision = 'confirm' then 'confirmed' else 'reversed' end,
                       'returnedPaisa', give_back, 'cancelledDuePaisa', cancelled_due), 'rpc');
end;
$$;

-- DECISION-010: Admin-verified technical loss on a completed session. The guest pays started minutes of the
-- remaining time; the difference is refunded from the platform share. Listener pay (connected seconds) unchanged.
create function public.admin_booking_technical_refund(p_booking uuid, p_loss_seconds integer, p_reason text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := booking_private.require_admin('bookings.manage');
  why text := nullif(btrim(p_reason), '');
  st booking.settlements%rowtype;
  b booking.bookings%rowtype;
  c record;
  diff bigint;
  src uuid := gen_random_uuid();
begin
  if why is null or char_length(why) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  select * into st from booking.settlements where booking_id = p_booking for update;
  if not found or st.outcome <> 'completed' then raise exception 'Only a completed session' using errcode = '22023'; end if;
  if st.technical_loss_seconds > 0 then raise exception 'Technical loss already applied' using errcode = '22023'; end if;
  select * into b from booking.bookings where id = p_booking;
  if p_loss_seconds is null or p_loss_seconds <= 0 or p_loss_seconds > booking_private.secs(b.ends_at - b.starts_at) then
    raise exception 'Invalid seconds' using errcode = '22023';
  end if;
  select * into c from booking_private.compute(b.starts_at, b.ends_at, b.reserved_paisa, b.customer_paisa, b.listener_paisa,
    b.guest_joined_at, b.listener_joined_at, b.ended_at, coalesce(b.end_cause, 'time_up_or_guest'), st.connected_seconds, p_loss_seconds);
  diff := st.guest_charge_paisa - c.guest_charge;
  if diff > 0 then
    perform booking_private.post(b.guest_id, 'refund', diff, b.id, 'technical_refund', 'বুকিং: যাচাইকৃত কারিগরি সমস্যার টাকা ফেরত', src);
    perform booking_private.post(null, 'platform', -diff, b.id, 'technical_refund', 'বুকিং: যাচাইকৃত কারিগরি সমস্যার টাকা ফেরত', src);
  end if;
  update booking.settlements set technical_loss_seconds = p_loss_seconds, technical_refund_paisa = greatest(diff, 0),
    guest_charge_paisa = guest_charge_paisa - greatest(diff, 0), guest_refund_paisa = guest_refund_paisa + greatest(diff, 0),
    platform_paisa = platform_paisa - greatest(diff, 0), chargeable_seconds = c.chargeable_s
    where booking_id = p_booking returning * into st;
  perform booking_private.log(actor, 'booking.technical_refund', p_booking, why);
  perform admin_core.write_audit(actor, 'booking.technical_refund', 'booking', p_booking::text, why,
    null, jsonb_build_object('lossSeconds', p_loss_seconds, 'refundPaisa', greatest(diff, 0)), 'rpc');
  return booking_private.settlement_json(st);
end;
$$;

-- Grants -----------------------------------------------------------------------------------------

revoke all on all tables in schema booking from public, anon, authenticated;
revoke all on all functions in schema booking_private from public, anon, authenticated;
revoke all on function public.booking_rates() from public, anon;
revoke all on function public.booking_rules() from public, anon;
revoke all on function public.booking_save_slot(uuid, timestamptz, timestamptz, integer, text) from public, anon;
revoke all on function public.booking_remove_slot(uuid) from public, anon;
revoke all on function public.booking_slots(uuid) from public, anon;
revoke all on function public.booking_listeners() from public, anon;
revoke all on function public.booking_my_bookings() from public, anon;
revoke all on function public.booking_my_due() from public, anon;
revoke all on function public.booking_book(uuid, timestamptz, integer, text) from public, anon;
revoke all on function public.booking_extend(uuid) from public, anon;
revoke all on function public.booking_heartbeat(uuid) from public, anon;
revoke all on function public.booking_end(uuid) from public, anon;
revoke all on function public.booking_tick(uuid) from public, anon;
revoke all on function public.booking_sweep() from public, anon;
revoke all on function public.admin_booking_overview() from public, anon;
revoke all on function public.admin_booking_cancel(uuid, text) from public, anon;
revoke all on function public.admin_booking_review_no_show(uuid, text, text) from public, anon;
revoke all on function public.admin_booking_technical_refund(uuid, integer, text) from public, anon;

grant execute on function public.booking_rates() to authenticated;
grant execute on function public.booking_rules() to authenticated;
grant execute on function public.booking_save_slot(uuid, timestamptz, timestamptz, integer, text) to authenticated;
grant execute on function public.booking_remove_slot(uuid) to authenticated;
grant execute on function public.booking_slots(uuid) to authenticated;
grant execute on function public.booking_listeners() to authenticated;
grant execute on function public.booking_my_bookings() to authenticated;
grant execute on function public.booking_my_due() to authenticated;
grant execute on function public.booking_book(uuid, timestamptz, integer, text) to authenticated;
grant execute on function public.booking_extend(uuid) to authenticated;
grant execute on function public.booking_heartbeat(uuid) to authenticated;
grant execute on function public.booking_end(uuid) to authenticated;
grant execute on function public.booking_tick(uuid) to authenticated;
grant execute on function public.booking_sweep() to authenticated, service_role;
grant execute on function public.admin_booking_overview() to authenticated;
grant execute on function public.admin_booking_cancel(uuid, text) to authenticated;
grant execute on function public.admin_booking_review_no_show(uuid, text, text) to authenticated;
grant execute on function public.admin_booking_technical_refund(uuid, integer, text) to authenticated;
