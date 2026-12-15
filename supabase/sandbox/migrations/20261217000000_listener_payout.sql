-- Listener payout (plan step 8): payout accounts (bKash / Nagad / bank), payout requests, admin review.
-- SANDBOX / STAGING ONLY. Production needs GK's separate OK.
--
-- Additive. The live withdrawal (public.cash_request + admin_review_cash on public.cash_requests) is NOT
-- touched and keeps working as today. This is a second, stricter path for the native Listener app:
--   * KYC: admin switch payout.settings.kyc_required, default OFF (GK 2026-12-15: optional for now). When ON,
--     KYC approved (admin_core.kyc_requests) is needed before any payout request, approval or payment.
--   * Suspended / closed accounts cannot request, and cannot be paid (support_private.is_blocked).
--   * Open booking penalty due is kept back: request <= wallet balance - open due (shared-core checkPayout).
--   * All money in paisa (bigint). No other unit anywhere.
--
-- Money moves only through the live ledger function support_private.cash_post with existing ledger kinds:
--   request  -> Listener 'withdrawal' -paisa, source = request id   (same reserve the live withdrawal uses)
--   reject / cancel -> Listener 'refund' +paisa, source = request id
--   paid     -> no ledger row (the reserve already left the wallet), like the live withdrawal.
-- live UNIQUE(kind, source) on cash_ledger makes a second reserve or a second refund for one request impossible.
--
-- Admin: payouts.read sees the queue (account number masked), payouts.manage approves / marks paid / rejects.
-- Every admin action: reason required, row lock, audit entry in admin_core.audit_log in the same transaction.
-- Payment is only allowed on or after the live payout calendar day (support_private.next_payout_day).
--
-- Finance reports (20261216000000_finance_reports.sql) read withdrawals from admin_core.withdrawal_requests,
-- a view over the live table + this one, so payouts made here show in reports (functions replaced at the end).

create schema payout;
revoke all on schema payout from public, anon, authenticated;

create table payout.settings (
  id boolean primary key default true check (id),
  min_paisa bigint not null default 10000 check (min_paisa >= 100),          -- ৳100, same as the live withdrawal
  max_paisa bigint not null default 5000000 check (max_paisa >= min_paisa),   -- ৳50,000 per request
  max_open integer not null default 3 check (max_open between 1 and 20),     -- pending + approved at once
  new_account_hold_hours integer not null default 24 check (new_account_hold_hours between 0 and 168),
  kyc_required boolean not null default false,                               -- GK 2026-12-15: optional for now
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into payout.settings default values;

create table payout.accounts (
  id uuid primary key default gen_random_uuid(),
  listener_id uuid not null references public.profiles(id),
  method text not null check (method in ('bkash', 'nagad', 'bank')),
  account_name text not null check (char_length(account_name) between 3 and 100),
  account_number text not null,
  bank_name text,
  branch text,
  routing_number text,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  check (case method
           when 'bank' then account_number ~ '^[0-9]{8,20}$' and routing_number ~ '^[0-9]{9}$'
                            and char_length(btrim(coalesce(bank_name, ''))) between 2 and 100
                            and char_length(btrim(coalesce(branch, ''))) between 2 and 100
           else account_number ~ '^01[3-9][0-9]{8}$' and bank_name is null and branch is null and routing_number is null
         end)
);
create unique index payout_accounts_one_active on payout.accounts(listener_id, method, account_number) where removed_at is null;
create index payout_accounts_number on payout.accounts(method, account_number) where removed_at is null;

create table payout.requests (
  id uuid primary key,                       -- made by the app: a retried tap is the same request
  listener_id uuid not null references public.profiles(id),
  account_id uuid not null references payout.accounts(id),
  -- Snapshot of where the money goes; later account edits never change a request.
  method text not null,
  account_name text not null,
  account_number text not null,
  bank_name text,
  branch text,
  routing_number text,
  paisa bigint not null check (paisa > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'paid', 'rejected', 'cancelled')),
  due_on date not null,
  ref text,
  reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'paid') = (ref is not null and paid_at is not null))
);
create index payout_requests_listener on payout.requests(listener_id, created_at desc);
create index payout_requests_status on payout.requests(status, due_on, created_at);
create unique index payout_requests_ref on payout.requests(method, ref) where ref is not null;

alter table payout.settings enable row level security;
alter table payout.accounts enable row level security;
alter table payout.requests enable row level security;
revoke all on payout.settings, payout.accounts, payout.requests from public, anon, authenticated;

create schema payout_private;
revoke all on schema payout_private from public, anon, authenticated;

-- Signed-in Listener that may use payout. Returns the uid.
create function payout_private.listener() returns uuid
language plpgsql stable security definer set search_path to '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from public.profiles where id = uid and role = 'b') then
    raise exception 'Listener account required' using errcode = '42501';
  end if;
  if support_private.is_blocked(uid) then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  return uid;
end;
$$;

create function payout_private.kyc_ok(p_listener uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from admin_core.kyc_requests where listener_id = p_listener and status = 'approved');
$$;

-- Open booking penalty due (0 when the booking backend is not installed).
-- KYC passes when the admin switch is OFF, or the Listener is KYC approved.
create function payout_private.kyc_pass(p_listener uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select not (select kyc_required from payout.settings) or payout_private.kyc_ok(p_listener);
$$;

create function payout_private.open_due(p_listener uuid) returns bigint
language plpgsql stable security definer set search_path to '' as $$
declare v bigint := 0;
begin
  if to_regclass('booking.dues') is not null then
    execute 'select coalesce(sum(remaining_paisa), 0)::bigint from booking.dues where listener_id = $1 and status = ''open'''
      into v using p_listener;
  end if;
  return v;
end;
$$;

create function payout_private.today() returns date
language sql stable set search_path to '' as $$ select (now() at time zone 'Asia/Dhaka')::date $$;

create function payout_private.mask(p_number text) returns text
language sql immutable set search_path to '' as $$
  select case when p_number is null then null else repeat('•', greatest(char_length(p_number) - 4, 0)) || right(p_number, 4) end
$$;

create function payout_private.notify(p_user uuid, p_body text, p_key text) returns void
language plpgsql security definer set search_path to '' as $$
begin
  perform support_private.post(p_user, null, 'withdrawal', p_body, p_key);
end;
$$;

revoke all on all functions in schema payout_private from public, anon, authenticated;

-- Listener: accounts ------------------------------------------------------------------------------

create function public.payout_my_accounts()
returns table(id uuid, method text, account_name text, account_number text, bank_name text, branch text,
              routing_number text, created_at timestamptz, usable_from timestamptz)
language plpgsql stable security definer set search_path to '' as $$
declare uid uuid := payout_private.listener();
begin
  return query
    select a.id, a.method, a.account_name, a.account_number, a.bank_name, a.branch, a.routing_number, a.created_at,
           a.created_at + make_interval(hours => s.new_account_hold_hours)
    from payout.accounts a cross join payout.settings s
    where a.listener_id = uid and a.removed_at is null
    order by a.created_at;
end;
$$;

create function public.payout_add_account(p_method text, p_account_name text, p_account_number text,
                                          p_bank_name text default null, p_branch text default null,
                                          p_routing_number text default null)
returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := payout_private.listener();
  new_id uuid;
begin
  -- Serialise per Listener so the 5-account limit holds under double taps.
  perform pg_advisory_xact_lock(hashtextextended('payout_account:' || uid::text, 0));
  if (select count(*) from payout.accounts where listener_id = uid and removed_at is null) >= 5 then
    raise exception 'Too many payout accounts' using errcode = '22023';
  end if;
  select a.id into new_id from payout.accounts a
    where a.listener_id = uid and a.removed_at is null and a.method = p_method and a.account_number = btrim(p_account_number);
  if new_id is not null then
    return new_id;   -- same account added again: keep the old one (and its hold time)
  end if;
  insert into payout.accounts(listener_id, method, account_name, account_number, bank_name, branch, routing_number)
    values (uid, p_method, btrim(p_account_name), btrim(p_account_number),
            case when p_method = 'bank' then btrim(p_bank_name) end,
            case when p_method = 'bank' then btrim(p_branch) end,
            case when p_method = 'bank' then btrim(p_routing_number) end)
    returning id into new_id;
  perform payout_private.notify(uid,
    'নতুন পেমেন্ট অ্যাকাউন্ট যোগ হয়েছে: ' || payout_private.mask(btrim(p_account_number)) || '। আপনি না করলে এখনই সাপোর্টে জানান।',
    'payout_account:' || new_id::text);
  return new_id;
exception when check_violation or not_null_violation then
  raise exception 'Invalid payout account' using errcode = '22023';
end;
$$;

create function public.payout_remove_account(p_account uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare uid uuid := payout_private.listener();
begin
  if exists (select 1 from payout.requests where account_id = p_account and listener_id = uid
             and status in ('pending', 'approved')) then
    raise exception 'Account has an open payout request' using errcode = '22023';
  end if;
  update payout.accounts set removed_at = now() where id = p_account and listener_id = uid and removed_at is null;
  if not found then
    raise exception 'Payout account not found' using errcode = '22023';
  end if;
end;
$$;

-- Listener: summary, requests ---------------------------------------------------------------------

create function public.payout_my_summary() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  uid uuid := payout_private.listener();
  s payout.settings%rowtype;
  bal bigint;
  due bigint;
begin
  select * into s from payout.settings;
  bal := coalesce((select balance_paisa from public.cash_wallets where user_id = uid), 0);
  due := payout_private.open_due(uid);
  return jsonb_build_object(
    'balancePaisa', bal,
    'duePaisa', due,
    'availablePaisa', greatest(bal - due, 0),
    'pendingPaisa', coalesce((select sum(paisa) from payout.requests where listener_id = uid and status in ('pending', 'approved')), 0),
    'openCount', (select count(*) from payout.requests where listener_id = uid and status in ('pending', 'approved')),
    'kycVerified', payout_private.kyc_ok(uid),
    'kycRequired', s.kyc_required,
    'minPaisa', s.min_paisa, 'maxPaisa', s.max_paisa, 'maxOpen', s.max_open,
    'nextPayoutDay', support_private.next_payout_day(payout_private.today()));
end;
$$;

create function public.payout_my_requests(p_offset integer default 0)
returns table(id uuid, account_id uuid, method text, account_number text, paisa bigint, status text, due_on date,
              ref text, reason text, created_at timestamptz, paid_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
declare uid uuid := payout_private.listener();
begin
  return query
    select r.id, r.account_id, r.method, payout_private.mask(r.account_number), r.paisa, r.status, r.due_on, r.ref,
           case when r.status in ('rejected', 'cancelled') then r.reason end, r.created_at, r.paid_at
    from payout.requests r where r.listener_id = uid
    order by r.created_at desc, r.id
    limit 25 offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create function public.payout_request(p_id uuid, p_account uuid, p_paisa bigint) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := payout_private.listener();
  s payout.settings%rowtype;
  acc payout.accounts%rowtype;
  prior payout.requests%rowtype;
  bal bigint;
  due bigint;
begin
  if p_id is null or p_account is null or p_paisa is null then
    raise exception 'Invalid payout request' using errcode = '22023';
  end if;
  -- One payout decision at a time per Listener: wallet row lock (also taken by cash_post and booking settle).
  insert into public.cash_wallets(user_id) values (uid) on conflict do nothing;
  select balance_paisa into bal from public.cash_wallets where user_id = uid for update;

  select * into prior from payout.requests where id = p_id;
  if found then
    if prior.listener_id = uid and prior.account_id = p_account and prior.paisa = p_paisa then
      return p_id;   -- retried tap
    end if;
    raise exception 'Request reference already used' using errcode = '22023';
  end if;

  if not payout_private.kyc_pass(uid) then
    raise exception 'KYC required' using errcode = '42501';
  end if;
  select * into s from payout.settings;
  if p_paisa < s.min_paisa or p_paisa > s.max_paisa then
    raise exception 'Payout amount out of range' using errcode = '22023';
  end if;
  select * into acc from payout.accounts where id = p_account and listener_id = uid and removed_at is null;
  if not found then
    raise exception 'Payout account not found' using errcode = '22023';
  end if;
  if acc.created_at + make_interval(hours => s.new_account_hold_hours) > now() then
    raise exception 'New payout account on hold' using errcode = '22023';
  end if;
  if (select count(*) from payout.requests where listener_id = uid and status in ('pending', 'approved')) >= s.max_open then
    raise exception 'Too many open payout requests' using errcode = '22023';
  end if;
  due := payout_private.open_due(uid);
  if p_paisa > bal - due then
    raise exception 'Insufficient payout balance' using errcode = '22023';
  end if;

  insert into payout.requests(id, listener_id, account_id, method, account_name, account_number, bank_name, branch,
                              routing_number, paisa, due_on)
    values (p_id, uid, acc.id, acc.method, acc.account_name, acc.account_number, acc.bank_name, acc.branch,
            acc.routing_number, p_paisa, support_private.next_payout_day(payout_private.today()));
  perform support_private.cash_post(uid, 'withdrawal', -p_paisa, p_id, 'উত্তোলনের জন্য সংরক্ষিত');
  perform payout_private.notify(uid, format('উত্তোলনের রিকোয়েস্ট: ৳%s', round(p_paisa::numeric / 100, 2)),
    'payout_request:' || p_id::text);
  return p_id;
end;
$$;

create function public.payout_cancel(p_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := payout_private.listener();
  r payout.requests%rowtype;
begin
  select * into r from payout.requests where id = p_id and listener_id = uid for update;
  if not found then
    raise exception 'Payout request not found' using errcode = '22023';
  end if;
  if r.status <> 'pending' then
    raise exception 'Only a pending request can be cancelled' using errcode = '22023';
  end if;
  update payout.requests set status = 'cancelled', reason = 'Listener cancelled', reviewed_at = now() where id = p_id;
  perform support_private.cash_post(uid, 'refund', r.paisa, p_id, 'বাতিল উত্তোলনের টাকা ফেরত');
end;
$$;

-- Admin ---------------------------------------------------------------------------------------------

create function public.admin_payout_requests(p_status text default 'pending', p_offset integer default 0)
returns table(id uuid, listener_id uuid, nickname text, legal_name text, kyc_verified boolean, blocked boolean,
              method text, account_name text, account_number text, bank_name text, branch text, routing_number text,
              shared_account boolean, paisa bigint, open_due_paisa bigint, status text, due_on date, payable_now boolean,
              ref text, reason text, reviewed_by_name text, reviewed_at timestamptz, paid_at timestamptz,
              created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path to '' as $$
declare
  full_number boolean;
begin
  perform admin_core.require('payouts.read');
  full_number := 'payouts.manage' = any(public.admin_permissions());
  if p_status not in ('pending', 'approved', 'paid', 'rejected', 'cancelled') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  return query
    select r.id, r.listener_id, p.nickname,
           (select k.legal_name from admin_core.kyc_requests k where k.listener_id = r.listener_id
             order by (k.status = 'approved') desc, k.submitted_at desc limit 1),
           payout_private.kyc_ok(r.listener_id), support_private.is_blocked(r.listener_id),
           r.method, r.account_name,
           case when full_number then r.account_number else payout_private.mask(r.account_number) end,
           r.bank_name, r.branch, r.routing_number,
           -- Same number used by another Listener: fraud signal for the reviewer, not an automatic block.
           exists (select 1 from payout.accounts a where a.method = r.method and a.account_number = r.account_number
                   and a.listener_id <> r.listener_id),
           r.paisa, payout_private.open_due(r.listener_id), r.status, r.due_on,
           r.status in ('pending', 'approved') and r.due_on <= payout_private.today(),
           r.ref, r.reason, rv.nickname, r.reviewed_at, r.paid_at, r.created_at, count(*) over ()
    from payout.requests r
    left join public.profiles p on p.id = r.listener_id
    left join public.profiles rv on rv.id = r.reviewed_by
    where r.status = p_status
    order by r.due_on, r.created_at, r.id
    limit 25 offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- Shared admin step: reason, row lock, not own request. Returns the locked row.
create function payout_private.admin_lock(p_id uuid, p_reason text, p_actor uuid) returns payout.requests
language plpgsql security definer set search_path to '' as $$
declare r payout.requests%rowtype;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  select * into r from payout.requests q where q.id = p_id for update;
  if not found then
    raise exception 'Payout request not found' using errcode = '22023';
  end if;
  if r.listener_id = p_actor then
    raise exception 'You cannot review your own payout' using errcode = '42501';
  end if;
  return r;
end;
$$;
revoke all on function payout_private.admin_lock(uuid, text, uuid) from public, anon, authenticated;

-- Checked, will be paid on the payout day.
create function public.admin_payout_approve(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('payouts.manage');
  r payout.requests%rowtype;
begin
  r := payout_private.admin_lock(p_id, p_reason, actor);
  if r.status <> 'pending' then
    raise exception 'Request already processed' using errcode = '22023';
  end if;
  if not payout_private.kyc_pass(r.listener_id) then
    raise exception 'KYC required' using errcode = '42501';
  end if;
  update payout.requests set status = 'approved', reviewed_by = actor, reviewed_at = now(), reason = btrim(p_reason)
    where id = p_id;
  perform admin_core.write_audit(actor, 'payout.approve', 'payout_request', p_id::text, p_reason,
    jsonb_build_object('status', 'pending', 'paisa', r.paisa, 'listener', r.listener_id),
    jsonb_build_object('status', 'approved'), 'rpc');
end;
$$;

create function public.admin_payout_mark_paid(p_id uuid, p_ref text, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('payouts.manage');
  r payout.requests%rowtype;
  reference text := upper(btrim(p_ref));
begin
  r := payout_private.admin_lock(p_id, p_reason, actor);
  if r.status not in ('pending', 'approved') then
    raise exception 'Request already processed' using errcode = '22023';
  end if;
  if reference is null or reference !~ '^[A-Z0-9]{4,40}$' then
    raise exception 'Invalid payment reference' using errcode = '22023';
  end if;
  if r.due_on > payout_private.today() then
    raise exception 'Payout is not due' using errcode = '22023';
  end if;
  -- Rules can change after the request: KYC revoked (while required) or account suspended means reject, not pay.
  if not payout_private.kyc_pass(r.listener_id) then
    raise exception 'KYC required' using errcode = '42501';
  end if;
  if support_private.is_blocked(r.listener_id) then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  begin
    update payout.requests set status = 'paid', ref = reference, paid_at = now(), reviewed_by = actor,
                               reviewed_at = now(), reason = btrim(p_reason)
      where id = p_id;
  exception when unique_violation then
    raise exception 'Payment reference already used' using errcode = '22023';
  end;
  perform admin_core.write_audit(actor, 'payout.paid', 'payout_request', p_id::text, p_reason,
    jsonb_build_object('status', r.status, 'paisa', r.paisa, 'listener', r.listener_id),
    jsonb_build_object('status', 'paid', 'method', r.method, 'ref', reference), 'rpc');
  perform payout_private.notify(r.listener_id, 'উত্তোলনের টাকা পাঠানো হয়েছে।', 'payout_paid:' || p_id::text);
end;
$$;

create function public.admin_payout_reject(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('payouts.manage');
  r payout.requests%rowtype;
begin
  r := payout_private.admin_lock(p_id, p_reason, actor);
  if r.status not in ('pending', 'approved') then
    raise exception 'Request already processed' using errcode = '22023';
  end if;
  update payout.requests set status = 'rejected', reviewed_by = actor, reviewed_at = now(), reason = btrim(p_reason)
    where id = p_id;
  perform support_private.cash_post(r.listener_id, 'refund', r.paisa, p_id, 'বাতিল উত্তোলনের টাকা ফেরত');
  perform admin_core.write_audit(actor, 'payout.reject', 'payout_request', p_id::text, p_reason,
    jsonb_build_object('status', r.status, 'paisa', r.paisa, 'listener', r.listener_id),
    jsonb_build_object('status', 'rejected', 'refunded_paisa', r.paisa), 'rpc');
  perform payout_private.notify(r.listener_id, 'উত্তোলনের রিকোয়েস্ট বাতিল হয়েছে, টাকা ওয়ালেটে ফেরত এসেছে।',
    'payout_reject:' || p_id::text);
end;
$$;

create function public.admin_payout_settings() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('payouts.read');
  return (select to_jsonb(s) - 'id' from payout.settings s);
end;
$$;

create function public.admin_payout_set_settings(p_min_paisa bigint, p_max_paisa bigint, p_max_open integer,
                                                 p_new_account_hold_hours integer, p_kyc_required boolean,
                                                 p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('payouts.manage');
  before_row payout.settings%rowtype;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  select * into before_row from payout.settings for update;
  update payout.settings set min_paisa = p_min_paisa, max_paisa = p_max_paisa, max_open = p_max_open,
                             new_account_hold_hours = p_new_account_hold_hours, kyc_required = p_kyc_required,
                             updated_by = actor, updated_at = now();
  perform admin_core.write_audit(actor, 'payout.settings', 'payout_settings', 'payout', p_reason,
    to_jsonb(before_row) - 'id' - 'updated_by' - 'updated_at',
    jsonb_build_object('min_paisa', p_min_paisa, 'max_paisa', p_max_paisa, 'max_open', p_max_open,
                       'new_account_hold_hours', p_new_account_hold_hours, 'kyc_required', p_kyc_required), 'rpc');
exception when check_violation or not_null_violation then
  raise exception 'Invalid payout settings' using errcode = '22023';
end;
$$;

-- Permissions: same staff matrix as admin_operations (payouts.read / payouts.manage). Nothing new.

do $$
declare f text;
begin
  foreach f in array array[
    'public.payout_my_accounts()', 'public.payout_add_account(text, text, text, text, text, text)',
    'public.payout_remove_account(uuid)', 'public.payout_my_summary()', 'public.payout_my_requests(integer)',
    'public.payout_request(uuid, uuid, bigint)', 'public.payout_cancel(uuid)',
    'public.admin_payout_requests(text, integer)', 'public.admin_payout_approve(uuid, text)',
    'public.admin_payout_mark_paid(uuid, text, text)', 'public.admin_payout_reject(uuid, text)',
    'public.admin_payout_settings()', 'public.admin_payout_set_settings(bigint, bigint, integer, integer, boolean, text)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- Finance reports: one view of every withdrawal (live table + this one). Admin-only through the report RPCs.
create view admin_core.withdrawal_requests as
  select q.id, q.user_id, q.paisa, q.status, q.reviewed_at, 'live'::text as origin
    from public.cash_requests q where q.kind = 'withdrawal'
  union all
  select r.id, r.listener_id, r.paisa, r.status, coalesce(r.paid_at, r.reviewed_at), 'native'::text
    from payout.requests r;
revoke all on admin_core.withdrawal_requests from public, anon, authenticated;

-- Replaced finance report functions (copied from 20261216000000_finance_reports.sql, unchanged except that
-- withdrawals are read from admin_core.withdrawal_requests). Grants are kept by CREATE OR REPLACE.

create or replace function public.admin_finance_report(p_from date, p_to date, p_bucket text default 'day')
returns table(
  period date,
  guest_spend_paisa bigint,
  guest_refund_paisa bigint,
  listener_earning_paisa bigint,
  platform_paisa bigint,
  penalty_paisa bigint,
  due_created_paisa bigint,
  due_recovered_paisa bigint,
  listener_gift_paisa bigint,
  reward_released_paisa bigint,
  reward_cost_paisa bigint,
  admin_credit_paisa bigint,
  topup_paisa bigint,
  payout_requested_paisa bigint,
  payout_paid_paisa bigint,
  payout_returned_paisa bigint,
  paid_minutes bigint,
  direct_expense_paisa bigint
)
language plpgsql stable security definer set search_path to '' as $$
declare
  r record;
  s record;
  v_step interval;
  v_reward_cte text;
  v_booking_cte text;
begin
  perform admin_core.require('finance.read');
  if p_bucket is null or p_bucket not in ('day', 'month') then
    raise exception 'Invalid bucket' using errcode = '22023';
  end if;
  select * into r from admin_core.finance_range(p_from, p_to, case when p_bucket = 'day' then 366 else 1100 end);
  select * into s from admin_core.finance_sources();
  v_step := case when p_bucket = 'day' then interval '1 day' else interval '1 month' end;

  v_reward_cte := case when to_regclass('growth.reward_ledger') is not null then
    'select date_trunc($3, g.created_at at time zone ''Asia/Dhaka'')::date as period, sum(g.amount_paisa)::bigint as paisa
       from growth.reward_ledger g where g.created_at >= $1 and g.created_at < $2 and g.status <> ''reversed'' group by 1'
    else 'select null::date as period, 0::bigint as paisa where false' end;

  v_booking_cte := case when to_regclass('booking.settlements') is not null
                          and to_regclass('booking.dues') is not null
                          and to_regclass('booking.due_recoveries') is not null then
    'select date_trunc($3, x.at at time zone ''Asia/Dhaka'')::date as period,
            sum(x.penalty)::bigint as penalty, sum(x.due_created)::bigint as due_created, sum(x.due_recovered)::bigint as due_recovered
       from (
         select st.settled_at as at, st.listener_penalty_paisa as penalty, 0::bigint as due_created, 0::bigint as due_recovered
           from booking.settlements st where st.settled_at >= $1 and st.settled_at < $2 and st.review <> ''reversed''
         union all
         select d.created_at, 0, d.original_paisa, 0 from booking.dues d where d.created_at >= $1 and d.created_at < $2
         union all
         select dr.created_at, 0, 0, dr.paisa from booking.due_recoveries dr
          where dr.created_at >= $1 and dr.created_at < $2 and not dr.returned
       ) x group by 1'
    else 'select null::date as period, 0::bigint as penalty, 0::bigint as due_created, 0::bigint as due_recovered where false' end;

  return query execute format($q$
    with buckets as (
      select generate_series(date_trunc($3, $5::timestamp), date_trunc($3, $6::timestamp), $7)::date as period
    ),
    led as (
      select date_trunc($3, l.created_at at time zone 'Asia/Dhaka')::date as period, l.kind, l.paisa,
             exists (select 1 from admin_core.withdrawal_requests q where q.id = l.source) as from_withdrawal,
             exists (select 1 from (%1$s) rw where rw.id = l.source) as from_reward,
             exists (select 1 from (%2$s) bs where bs.source = l.source and bs.ledger_kind = l.kind) as from_booking
        from public.cash_ledger l
       where l.created_at >= $1 and l.created_at < $2
    ),
    lsum as (
      select period,
             coalesce(-sum(paisa) filter (where kind = 'charge'), 0)::bigint as spend,
             coalesce(sum(paisa) filter (where kind = 'refund' and not from_withdrawal), 0)::bigint as refund,
             coalesce(sum(paisa) filter (where kind = 'earning'), 0)::bigint as earning,
             coalesce(sum(paisa) filter (where kind = 'platform'), 0)::bigint as platform,
             coalesce(sum(paisa) filter (where kind = 'bonus' and not from_reward), 0)::bigint as gift,
             coalesce(sum(paisa) filter (where kind = 'bonus' and from_reward), 0)::bigint as reward_released,
             coalesce(sum(paisa) filter (where kind = 'adjustment' and not from_booking), 0)::bigint as credit,
             coalesce(sum(paisa) filter (where kind = 'deposit'), 0)::bigint as topup,
             coalesce(-sum(paisa) filter (where kind = 'withdrawal'), 0)::bigint as requested,
             coalesce(sum(paisa) filter (where kind = 'refund' and from_withdrawal), 0)::bigint as returned
        from led group by period
    ),
    paid as (
      select date_trunc($3, q.reviewed_at at time zone 'Asia/Dhaka')::date as period, sum(q.paisa)::bigint as paisa
        from admin_core.withdrawal_requests q
       where q.status = 'paid' and q.reviewed_at >= $1 and q.reviewed_at < $2
       group by 1
    ),
    mins as (
      select date_trunc($3, d.closed_at at time zone 'Asia/Dhaka')::date as period,
             sum(ceil(d.paid_seconds / 60.0))::bigint as minutes
        from public.cash_dispatches d
       where d.closed_at >= $1 and d.closed_at < $2 and coalesce(d.paid_seconds, 0) > 0
       group by 1
    ),
    rw as (%3$s),
    bk as (%4$s)
    select b.period,
           coalesce(l.spend, 0), coalesce(l.refund, 0), coalesce(l.earning, 0), coalesce(l.platform, 0),
           coalesce(bk.penalty, 0)::bigint, coalesce(bk.due_created, 0)::bigint, coalesce(bk.due_recovered, 0)::bigint,
           coalesce(l.gift, 0), coalesce(l.reward_released, 0), coalesce(rw.paisa, 0)::bigint, coalesce(l.credit, 0),
           coalesce(l.topup, 0), coalesce(l.requested, 0), coalesce(p.paisa, 0)::bigint, coalesce(l.returned, 0),
           coalesce(m.minutes, 0)::bigint, (coalesce(m.minutes, 0) * $4)::bigint
      from buckets b
      left join lsum l on l.period = b.period
      left join paid p on p.period = b.period
      left join mins m on m.period = b.period
      left join rw on rw.period = b.period
      left join bk on bk.period = b.period
     order by b.period
  $q$, s.reward_ids, s.booking_sources, v_reward_cte, v_booking_cte)
  using r.range_start, r.range_end, p_bucket, s.expense_per_minute, p_from::timestamp, p_to::timestamp, v_step;
end;
$$;

-- Period totals, current open amounts and the 20% view ---------------------------------------------

create or replace function public.admin_finance_summary(p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  s record;
  t record;
  v_due_open bigint := 0;
  v_reward_held bigint := 0;
  v_contribution bigint;
  v_limit bigint;
  v_net bigint;
begin
  perform admin_core.require('finance.read');
  select * into s from admin_core.finance_sources();
  select coalesce(sum(guest_spend_paisa), 0)::bigint as spend, coalesce(sum(guest_refund_paisa), 0)::bigint as refund,
         coalesce(sum(listener_earning_paisa), 0)::bigint as earning, coalesce(sum(platform_paisa), 0)::bigint as platform,
         coalesce(sum(penalty_paisa), 0)::bigint as penalty, coalesce(sum(due_created_paisa), 0)::bigint as due_created,
         coalesce(sum(due_recovered_paisa), 0)::bigint as due_recovered, coalesce(sum(listener_gift_paisa), 0)::bigint as gift,
         coalesce(sum(reward_released_paisa), 0)::bigint as reward_released, coalesce(sum(reward_cost_paisa), 0)::bigint as reward_cost,
         coalesce(sum(admin_credit_paisa), 0)::bigint as credit, coalesce(sum(topup_paisa), 0)::bigint as topup,
         coalesce(sum(payout_requested_paisa), 0)::bigint as requested, coalesce(sum(payout_paid_paisa), 0)::bigint as paid,
         coalesce(sum(payout_returned_paisa), 0)::bigint as returned, coalesce(sum(paid_minutes), 0)::bigint as minutes,
         coalesce(sum(direct_expense_paisa), 0)::bigint as expense
    into t from public.admin_finance_report(p_from, p_to, 'month');

  if to_regclass('booking.dues') is not null then
    execute 'select coalesce(sum(remaining_paisa), 0)::bigint from booking.dues where status = ''open''' into v_due_open;
  end if;
  if to_regclass('growth.reward_ledger') is not null then
    execute 'select coalesce(sum(amount_paisa), 0)::bigint from growth.reward_ledger where status = ''held''' into v_reward_held;
  end if;

  v_contribution := t.spend - t.refund - t.earning - t.expense;
  v_limit := greatest(v_contribution, 0) * s.share_bps / 10000;
  v_net := t.platform - t.gift - t.credit - t.reward_cost - t.expense;

  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'totals', to_jsonb(t),
    'open', jsonb_build_object(
      'guest_wallets_paisa', (select coalesce(sum(w.balance_paisa), 0)::bigint from public.cash_wallets w
                               join public.profiles p on p.id = w.user_id where p.role = 'a'),
      'listener_wallets_paisa', (select coalesce(sum(w.balance_paisa), 0)::bigint from public.cash_wallets w
                                  join public.profiles p on p.id = w.user_id where p.role = 'b'),
      'payout_pending_paisa', (select coalesce(sum(q.paisa), 0)::bigint from admin_core.withdrawal_requests q
                                where q.status in ('pending', 'approved')),
      'payout_pending_count', (select count(*) from admin_core.withdrawal_requests q
                                where q.status in ('pending', 'approved')),
      'due_open_paisa', v_due_open,
      'reward_held_paisa', v_reward_held),
    'profit', jsonb_build_object(
      'contribution_paisa', v_contribution,
      'share_bps', s.share_bps,
      'reward_limit_paisa', v_limit,
      'reward_cost_paisa', t.reward_cost,
      'within_limit', t.reward_cost <= v_limit,
      'expense_per_minute_paisa', s.expense_per_minute,
      'net_result_paisa', v_net),
    'sources', jsonb_build_object(
      'rewards', to_regclass('growth.reward_ledger') is not null,
      'booking', to_regclass('booking.settlements') is not null));
end;
$$;

-- Listener settlement --------------------------------------------------------------------------

create or replace function public.admin_finance_settlement(p_from date, p_to date)
returns table(
  listener_id uuid,
  nickname text,
  earning_paisa bigint,
  gift_paisa bigint,
  reward_released_paisa bigint,
  booking_adjustment_paisa bigint,
  payout_requested_paisa bigint,
  payout_paid_paisa bigint,
  payout_pending_paisa bigint,
  balance_paisa bigint,
  due_open_paisa bigint,
  kyc_verified boolean
)
language plpgsql stable security definer set search_path to '' as $$
declare
  r record;
  s record;
  v_due text;
  v_kyc text;
begin
  perform admin_core.require('finance.read');
  select * into r from admin_core.finance_range(p_from, p_to, 1100);
  select * into s from admin_core.finance_sources();
  v_due := case when to_regclass('booking.dues') is not null
    then 'select d.listener_id, sum(d.remaining_paisa)::bigint as paisa from booking.dues d where d.status = ''open'' group by 1'
    else 'select null::uuid as listener_id, 0::bigint as paisa where false' end;
  v_kyc := case when to_regclass('admin_core.kyc_requests') is not null
    then 'select distinct k.listener_id from admin_core.kyc_requests k where k.status = ''approved'''
    else 'select null::uuid as listener_id where false' end;

  return query execute format($q$
    with led as (
      select l.user_id, l.kind, l.paisa,
             exists (select 1 from (%1$s) rw where rw.id = l.source) as from_reward,
             exists (select 1 from (%2$s) bs where bs.source = l.source and bs.ledger_kind = l.kind) as from_booking
        from public.cash_ledger l join public.profiles p on p.id = l.user_id
       where p.role = 'b' and l.created_at >= $1 and l.created_at < $2
    ),
    lsum as (
      select user_id,
             coalesce(sum(paisa) filter (where kind = 'earning'), 0)::bigint as earning,
             coalesce(sum(paisa) filter (where kind = 'bonus' and not from_reward), 0)::bigint as gift,
             coalesce(sum(paisa) filter (where kind = 'bonus' and from_reward), 0)::bigint as reward,
             coalesce(sum(paisa) filter (where kind = 'adjustment' and from_booking), 0)::bigint as booking_adj,
             coalesce(-sum(paisa) filter (where kind = 'withdrawal'), 0)::bigint as requested
        from led group by user_id
    ),
    paid as (
      select q.user_id, sum(q.paisa)::bigint as paisa from admin_core.withdrawal_requests q
       where q.status = 'paid' and q.reviewed_at >= $1 and q.reviewed_at < $2 group by 1
    ),
    pending as (
      select q.user_id, sum(q.paisa)::bigint as paisa from admin_core.withdrawal_requests q
       where q.status in ('pending', 'approved') group by 1
    ),
    due as (%3$s),
    kyc as (%4$s),
    people as (
      select user_id from lsum union select user_id from paid union select user_id from pending
      union select listener_id from due
      union select w.user_id from public.cash_wallets w join public.profiles p on p.id = w.user_id
       where p.role = 'b' and w.balance_paisa <> 0
    )
    select pr.id, pr.nickname,
           coalesce(l.earning, 0), coalesce(l.gift, 0), coalesce(l.reward, 0), coalesce(l.booking_adj, 0),
           coalesce(l.requested, 0), coalesce(pd.paisa, 0)::bigint, coalesce(pn.paisa, 0)::bigint,
           coalesce(w.balance_paisa, 0)::bigint, coalesce(du.paisa, 0)::bigint,
           exists (select 1 from kyc k where k.listener_id = pr.id)
      from people x
      join public.profiles pr on pr.id = x.user_id and pr.role = 'b'
      left join lsum l on l.user_id = pr.id
      left join paid pd on pd.user_id = pr.id
      left join pending pn on pn.user_id = pr.id
      left join due du on du.listener_id = pr.id
      left join public.cash_wallets w on w.user_id = pr.id
     order by coalesce(pn.paisa, 0) + coalesce(w.balance_paisa, 0) desc, pr.nickname, pr.id
     limit 2000
  $q$, s.reward_ids, s.booking_sources, v_due, v_kyc)
  using r.range_start, r.range_end;
end;
$$;


