-- 70: newest first on 3 admin lists (order only; same columns, same checks, same filters).
-- Based on the live definitions. Rollback: 70_newest_first_rollback.sql
create or replace function public.admin_kyc_queue(p_status text default 'pending', p_offset integer default 0)
returns table(id uuid, listener_id uuid, nickname text, legal_name text, date_of_birth date, age integer, doc_type text, doc_last4 text, status text, submitted_at timestamptz, reviewed_by_name text, reviewed_at timestamptz, review_reason text, total bigint)
language plpgsql stable security definer set search_path to ''
as $function$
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
  order by k.submitted_at desc, k.id desc
  limit 25 offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

create or replace function public.admin_payout_requests(p_status text default 'pending', p_offset integer default 0)
returns table(id uuid, listener_id uuid, nickname text, legal_name text, kyc_verified boolean, blocked boolean, method text, account_name text, account_number text, bank_name text, branch text, routing_number text, shared_account boolean, paisa bigint, open_due_paisa bigint, status text, due_on date, payable_now boolean, ref text, reason text, reviewed_by_name text, reviewed_at timestamptz, paid_at timestamptz, created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path to ''
as $function$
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
           exists (select 1 from payout.accounts a where a.method = r.method and a.account_number = r.account_number
                   and a.listener_id <> r.listener_id),
           r.paisa, payout_private.open_due(r.listener_id), r.status, r.due_on,
           r.status in ('pending', 'approved') and r.due_on <= payout_private.today(),
           r.ref, r.reason, rv.nickname, r.reviewed_at, r.paid_at, r.created_at, count(*) over ()
    from payout.requests r
    left join public.profiles p on p.id = r.listener_id
    left join public.profiles rv on rv.id = r.reviewed_by
    where r.status = p_status
    order by r.created_at desc, r.id desc
    limit 25 offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

create or replace function public.admin_wallet_withdrawals_by_status(p_status text, p_offset integer)
returns table(id uuid, user_id uuid, nickname text, paisa bigint, status text, method text, account text, ref text, due_on date, created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path to ''
as $function$
begin
  perform admin_core.require('payouts.read');
  return query
    select r.id,r.user_id,p.nickname::text,r.paisa::bigint,r.status,r.method,
      case when 'payouts.manage'=any(public.admin_permissions()) then r.account
        when r.account is not null then payout_private.mask(r.account) end,
      r.ref,r.due_on,r.created_at,count(*) over ()
    from public.cash_requests r join public.profiles p on p.id=r.user_id
    where r.kind='withdrawal' and r.status=p_status
    order by r.created_at desc,r.id desc
    limit 25 offset greatest(coalesce(p_offset,0),0);
end;
$function$;
