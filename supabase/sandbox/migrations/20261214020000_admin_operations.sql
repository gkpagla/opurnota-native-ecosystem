-- Admin operations: KYC review, payout/deposit review audit, wallet credit audit, booking permissions.
-- Follows 20261214000000_admin_foundation.sql and 20261214010000_admin_rewards_permissions.sql.
-- SANDBOX ONLY until GK approves. Additive: new admin_core table + new public RPCs; replaces only
-- admin_core.role_permissions() and public.admin_record_audit() (both from this sandbox set, not live).
-- Live tables, RLS and financial RPCs (cash_requests, admin_review_cash, admin_adjust_cash) are NOT touched.
--
-- New permissions (GK rule: finance is a separate permission):
--   bookings.read / bookings.manage : booking review, admin cancel (full refund), no-show confirm/reverse
--   kyc.read / kyc.manage           : listener KYC queue, approve / reject / revoke
--   payouts.read / payouts.manage   : deposit + withdrawal queue, mark paid / reject (finance)
--   wallet.adjust                   : direct Guest wallet credit with reason (finance)

create or replace function admin_core.role_permissions(p_role text) returns text[]
language sql immutable set search_path to '' as $$
  select case p_role
    when 'owner' then array['users.read', 'users.manage', 'rates.read', 'rates.manage', 'notices.manage',
                            'flags.manage', 'settings.manage', 'audit.read', 'staff.manage',
                            'rewards.read', 'rewards.manage',
                            'bookings.read', 'bookings.manage', 'kyc.read', 'kyc.manage',
                            'payouts.read', 'payouts.manage', 'wallet.adjust']
    when 'operations' then array['users.read', 'users.manage', 'rates.read', 'notices.manage',
                                 'flags.manage', 'settings.manage', 'audit.read', 'rewards.read',
                                 'bookings.read', 'bookings.manage', 'kyc.read', 'kyc.manage', 'payouts.read']
    when 'finance' then array['users.read', 'rates.read', 'rates.manage', 'audit.read',
                              'rewards.read', 'rewards.manage',
                              'bookings.read', 'kyc.read', 'payouts.read', 'payouts.manage', 'wallet.adjust']
    when 'support' then array['users.read', 'rates.read', 'bookings.read']
    when 'viewer' then array['users.read', 'rates.read', 'audit.read', 'rewards.read',
                             'bookings.read', 'kyc.read', 'payouts.read']
    else array[]::text[]
  end;
$$;
revoke all on function admin_core.role_permissions(text) from public, anon, authenticated;

-- Client audit for actions done through live RPCs we do not modify.
create or replace function public.admin_record_audit(
  p_action text, p_target_type text, p_target_id text, p_reason text, p_before jsonb, p_after jsonb
) returns void
language plpgsql security definer set search_path to '' as $$
declare
  needed text := case
    when p_action in ('cash.deposit_approve', 'cash.deposit_reject', 'cash.withdrawal_paid', 'cash.withdrawal_reject')
      then 'payouts.manage'
    when p_action = 'wallet.credit' then 'wallet.adjust'
    else null
  end;
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_action not in ('account.suspend', 'account.unsuspend', 'account.verify', 'account.unverify',
                      'rate.customer_set', 'rate.listener_set', 'notice.publish',
                      'cash.deposit_approve', 'cash.deposit_reject', 'cash.withdrawal_paid', 'cash.withdrawal_reject',
                      'wallet.credit') then
    raise exception 'Unknown audit action' using errcode = '22023';
  end if;
  if needed is not null then
    perform admin_core.require(needed);
    if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
      raise exception 'Reason required' using errcode = '22023';
    end if;
  end if;
  perform admin_core.write_audit(auth.uid(), p_action, p_target_type, p_target_id, p_reason, p_before, p_after, 'client');
end;
$$;

-- KYC ------------------------------------------------------------------------------------------
-- Text facts only. Document photos need a private storage bucket on staging (plan step 8); until
-- then a reviewer checks the document out of band and records the last 4 characters.

create table admin_core.kyc_requests (
  id uuid primary key default gen_random_uuid(),
  listener_id uuid not null,
  legal_name text not null check (char_length(btrim(legal_name)) between 2 and 100),
  date_of_birth date not null,
  doc_type text not null check (doc_type in ('nid', 'passport', 'birth_certificate', 'driving_licence')),
  doc_last4 text not null check (doc_last4 ~ '^[0-9A-Z]{4}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'revoked')),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_reason text
);
create unique index kyc_one_open_per_listener on admin_core.kyc_requests(listener_id)
  where status in ('pending', 'approved');
create index kyc_requests_status on admin_core.kyc_requests(status, submitted_at);
alter table admin_core.kyc_requests enable row level security;
revoke all on admin_core.kyc_requests from public, anon, authenticated;

create function admin_core.kyc_mirror(p_listener uuid, p_verified boolean, p_actor uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  -- V3 reward/referral release reads growth.kyc_verified_listeners (PR 8). Keep it in sync when present.
  if to_regclass('growth.kyc_verified_listeners') is null then
    return;
  end if;
  if p_verified then
    execute 'insert into growth.kyc_verified_listeners(listener_id, verified_by) values ($1, $2)
             on conflict (listener_id) do nothing' using p_listener, p_actor;
  else
    execute 'delete from growth.kyc_verified_listeners where listener_id = $1' using p_listener;
  end if;
end;
$$;
revoke all on function admin_core.kyc_mirror(uuid, boolean, uuid) from public, anon, authenticated;

-- Listener submits KYC facts. 18+ only (GK rule).
create function public.kyc_submit(p_legal_name text, p_date_of_birth date, p_doc_type text, p_doc_last4 text)
returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := auth.uid();
  new_id uuid;
begin
  if uid is null or not exists (select 1 from public.profiles where id = uid and role = 'b') then
    raise exception 'Listener account required' using errcode = '42501';
  end if;
  if p_date_of_birth is null or p_date_of_birth > ((now() at time zone 'Asia/Dhaka')::date - interval '18 years')::date then
    raise exception 'Must be 18 or older' using errcode = '22023';
  end if;
  if exists (select 1 from admin_core.kyc_requests where listener_id = uid and status in ('pending', 'approved')) then
    raise exception 'KYC already submitted' using errcode = '22023';
  end if;
  insert into admin_core.kyc_requests(listener_id, legal_name, date_of_birth, doc_type, doc_last4)
    values (uid, btrim(p_legal_name), p_date_of_birth, p_doc_type, upper(btrim(p_doc_last4)))
    returning id into new_id;
  return new_id;
exception when check_violation then
  raise exception 'Invalid KYC details' using errcode = '22023';
end;
$$;

create function public.kyc_my_status() returns table(status text, submitted_at timestamptz, review_reason text)
language sql stable security definer set search_path to '' as $$
  select k.status, k.submitted_at, case when k.status in ('rejected', 'revoked') then k.review_reason end
  from admin_core.kyc_requests k where k.listener_id = auth.uid()
  order by k.submitted_at desc limit 1;
$$;

create function public.admin_kyc_queue(p_status text default 'pending', p_offset integer default 0)
returns table(id uuid, listener_id uuid, nickname text, legal_name text, date_of_birth date, age integer,
              doc_type text, doc_last4 text, status text, submitted_at timestamptz,
              reviewed_by_name text, reviewed_at timestamptz, review_reason text, total bigint)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('kyc.read');
  if p_status not in ('pending', 'approved', 'rejected', 'revoked') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  return query
    select k.id, k.listener_id, p.nickname, k.legal_name, k.date_of_birth,
           extract(year from age((now() at time zone 'Asia/Dhaka')::date, k.date_of_birth))::integer,
           k.doc_type, k.doc_last4, k.status, k.submitted_at, r.nickname, k.reviewed_at, k.review_reason,
           count(*) over ()
    from admin_core.kyc_requests k
    left join public.profiles p on p.id = k.listener_id
    left join public.profiles r on r.id = k.reviewed_by
    where k.status = p_status
    order by k.submitted_at, k.id
    limit 25 offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create function public.admin_review_kyc(p_request uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('kyc.manage');
  req admin_core.kyc_requests%rowtype;
  new_status text;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  new_status := case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' end;
  if new_status is null then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;
  select * into req from admin_core.kyc_requests where id = p_request for update;
  if not found or req.status <> 'pending' then
    raise exception 'KYC request is not pending' using errcode = '22023';
  end if;
  if new_status = 'approved' and req.date_of_birth > ((now() at time zone 'Asia/Dhaka')::date - interval '18 years')::date then
    raise exception 'Must be 18 or older' using errcode = '22023';
  end if;
  update admin_core.kyc_requests
    set status = new_status, reviewed_by = actor, reviewed_at = now(), review_reason = btrim(p_reason)
    where id = p_request;
  if new_status = 'approved' then
    perform admin_core.kyc_mirror(req.listener_id, true, actor);
  end if;
  perform admin_core.write_audit(actor, 'kyc.' || p_decision, 'listener', req.listener_id::text, p_reason,
    jsonb_build_object('status', 'pending', 'request', req.id),
    jsonb_build_object('status', new_status, 'doc_type', req.doc_type), 'rpc');
end;
$$;

create function public.admin_revoke_kyc(p_listener uuid, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('kyc.manage');
  req_id uuid;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  update admin_core.kyc_requests
    set status = 'revoked', reviewed_by = actor, reviewed_at = now(), review_reason = btrim(p_reason)
    where listener_id = p_listener and status = 'approved'
    returning id into req_id;
  if req_id is null then
    raise exception 'Listener is not KYC verified' using errcode = '22023';
  end if;
  perform admin_core.kyc_mirror(p_listener, false, actor);
  perform admin_core.write_audit(actor, 'kyc.revoke', 'listener', p_listener::text, p_reason,
    jsonb_build_object('status', 'approved', 'request', req_id), jsonb_build_object('status', 'revoked'), 'rpc');
end;
$$;

-- KYC badge for the payout queue and user pages (GK rule: no payout without KYC).
create function public.admin_kyc_status(p_users uuid[]) returns table(user_id uuid, verified boolean)
language plpgsql stable security definer set search_path to '' as $$
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if not ('kyc.read' = any(public.admin_permissions()) or 'payouts.read' = any(public.admin_permissions())) then
    raise exception 'Permission kyc.read required' using errcode = '42501';
  end if;
  return query
    select u, exists (select 1 from admin_core.kyc_requests k where k.listener_id = u and k.status = 'approved')
    from unnest(coalesce(p_users, array[]::uuid[])) as u;
end;
$$;

revoke all on function public.kyc_submit(text, date, text, text) from public, anon;
revoke all on function public.kyc_my_status() from public, anon;
revoke all on function public.admin_kyc_queue(text, integer) from public, anon;
revoke all on function public.admin_review_kyc(uuid, text, text) from public, anon;
revoke all on function public.admin_revoke_kyc(uuid, text) from public, anon;
revoke all on function public.admin_kyc_status(uuid[]) from public, anon;

grant execute on function public.kyc_submit(text, date, text, text) to authenticated;
grant execute on function public.kyc_my_status() to authenticated;
grant execute on function public.admin_kyc_queue(text, integer) to authenticated;
grant execute on function public.admin_review_kyc(uuid, text, text) to authenticated;
grant execute on function public.admin_revoke_kyc(uuid, text) to authenticated;
grant execute on function public.admin_kyc_status(uuid[]) to authenticated;
