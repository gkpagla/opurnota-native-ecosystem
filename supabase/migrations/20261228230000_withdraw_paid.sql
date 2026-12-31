-- 71: Main Account Withdrawals (paid + pending) and Available balance reports. New read-only functions; nothing existing is changed. Safe to run more than once.
-- Rollback: 71_withdraw_paid_rollback.sql
create or replace function public.admin_account_withdraw_paid(p_from date, p_to date, p_limit integer default 200)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare
  a timestamptz := mainacct.dstart(p_from);
  b timestamptz := mainacct.dstart(p_to + 1);
  full_no boolean;
  res jsonb;
begin
  perform admin_core.require('finance.read');
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1100 then
    raise exception 'Bad date range' using errcode = '22023';
  end if;
  full_no := 'payouts.manage' = any(public.admin_permissions());
  with paid as (
    select r.id, 'web'::text as source, r.user_id, r.paisa::bigint as paisa, r.method, r.account as acct,
           r.ref, r.created_at as requested_at, coalesce(r.reviewed_at, r.created_at) as paid_at
      from public.cash_requests r
     where r.kind = 'withdrawal' and r.status = 'paid'
    union all
    select q.id, 'app', q.listener_id, q.paisa::bigint, q.method, q.account_number,
           q.ref, q.created_at, coalesce(q.paid_at, q.reviewed_at, q.created_at)
      from payout.requests q
     where q.status = 'paid'
  ), inp as (select * from paid where paid_at >= a and paid_at < b),
  pend as (
    select r.paisa::bigint as paisa from public.cash_requests r where r.kind = 'withdrawal' and r.status in ('pending','approved')
    union all
    select q.paisa::bigint from payout.requests q where q.status in ('pending','approved')
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'paid_total', coalesce((select sum(paisa) from inp), 0),
    'paid_count', (select count(*) from inp),
    'paid_web', coalesce((select sum(paisa) from inp where source = 'web'), 0),
    'paid_app', coalesce((select sum(paisa) from inp where source = 'app'), 0),
    'pending_total', coalesce((select sum(paisa) from pend), 0),
    'pending_count', (select count(*) from pend),
    'full_account', full_no,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'source', x.source, 'user_id', x.user_id, 'name', coalesce(pr.nickname, ''),
        'paisa', x.paisa, 'method', x.method,
        'account', case when full_no then x.acct when x.acct is not null then payout_private.mask(x.acct) end,
        'ref', x.ref, 'requested_at', x.requested_at, 'paid_at', x.paid_at)
        order by x.paid_at desc, x.id desc)
      from (select * from inp order by paid_at desc, id desc limit least(greatest(coalesce(p_limit, 200), 0), 500)) x
      left join public.profiles pr on pr.id = x.user_id), '[]'::jsonb))
  into res;
  return res;
end $function$;

-- Pending withdrawals (web + app), newest request first. Not limited by period.
create or replace function public.admin_account_withdraw_pending(p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare full_no boolean; res jsonb;
begin
  perform admin_core.require('finance.read');
  full_no := 'payouts.manage' = any(public.admin_permissions());
  with pend as (
    select r.id, 'web'::text as source, r.user_id, r.paisa::bigint as paisa, r.status, r.method, r.account as acct, r.due_on, r.created_at
      from public.cash_requests r where r.kind = 'withdrawal' and r.status in ('pending','approved')
    union all
    select q.id, 'app', q.listener_id, q.paisa::bigint, q.status, q.method, q.account_number, q.due_on, q.created_at
      from payout.requests q where q.status in ('pending','approved')
  )
  select jsonb_build_object(
    'pending_total', coalesce((select sum(paisa) from pend), 0),
    'pending_count', (select count(*) from pend),
    'full_account', full_no,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'source', x.source, 'user_id', x.user_id, 'name', coalesce(pr.nickname, ''), 'paisa', x.paisa,
        'method', x.method,
        'account', case when full_no then x.acct when x.acct is not null then payout_private.mask(x.acct) end,
        'due_on', x.due_on, 'requested_at', x.created_at) order by x.created_at desc, x.id desc)
      from (select * from pend order by created_at desc, id desc
            limit least(greatest(coalesce(p_limit, 50), 0), 200) offset greatest(coalesce(p_offset, 0), 0)) x
      left join public.profiles pr on pr.id = x.user_id), '[]'::jsonb))
  into res;
  return res;
end $function$;

-- Available balance of Guests ('guest') or Listeners ('listener'): only people whose wallet is not 0.
-- Totals use the same wallet table and roles as Money owed (Guest = role a, Listener = role b).
create or replace function public.admin_account_balances(p_role text, p_sort text default 'recent', p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare rl text; res jsonb;
begin
  perform admin_core.require('finance.read');
  rl := case p_role when 'guest' then 'a' when 'listener' then 'b' else null end;
  if rl is null then raise exception 'Bad role' using errcode = '22023'; end if;
  with w as (
    select w.user_id, w.balance_paisa::bigint as bal from public.cash_wallets w
      join public.profiles p on p.id = w.user_id
     where p.role = rl and w.balance_paisa <> 0
  ), tot as (select coalesce(sum(bal), 0) as total, count(*) as people from w),
  lm as (
    select w.user_id, w.bal, (select max(l.created_at) from public.cash_ledger l where l.user_id = w.user_id and l.kind <> 'platform') as last_at
      from w
  ), pg as (
    select * from lm
     order by case when p_sort = 'highest' then bal end desc nulls last, last_at desc nulls last, user_id
     limit least(greatest(coalesce(p_limit, 50), 0), 200) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object('role', p_role, 'total', (select total from tot), 'people', (select people from tot),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', pg.user_id, 'name', coalesce(pr.nickname, ''), 'balance', pg.bal, 'last_at', pg.last_at,
        'pending_withdrawal', case when rl = 'b' then (select coalesce(sum(q.paisa), 0) from admin_core.withdrawal_requests q where q.user_id = pg.user_id and q.status = 'pending') end)
        order by case when p_sort = 'highest' then pg.bal end desc nulls last, pg.last_at desc nulls last, pg.user_id)
      from pg left join public.profiles pr on pr.id = pg.user_id), '[]'::jsonb))
  into res;
  return res;
end $function$;

revoke all on function public.admin_account_withdraw_paid(date, date, integer) from public, anon;
revoke all on function public.admin_account_withdraw_pending(integer, integer) from public, anon;
revoke all on function public.admin_account_balances(text, text, integer, integer) from public, anon;
grant execute on function public.admin_account_withdraw_paid(date, date, integer) to authenticated;
grant execute on function public.admin_account_withdraw_pending(integer, integer) to authenticated;
grant execute on function public.admin_account_balances(text, text, integer, integer) to authenticated;
