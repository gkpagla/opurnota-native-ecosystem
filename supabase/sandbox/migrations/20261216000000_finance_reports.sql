-- Admin finance reports and settlement (GK plan, Admin controls: "Reports and settlement").
-- Follows 20261214000000_admin_foundation.sql .. 20261214020000_admin_operations.sql.
--
-- SANDBOX ONLY until GK approves a production apply.
-- READ-ONLY: every report function only SELECTs. No live table, RLS policy, trigger or live money
-- function (cash_post, cash_close, admin_review_cash, admin_adjust_cash, ...) is created, altered or called.
-- The only write is one audit row when a CSV is exported (admin_core.audit_log, sandbox table).
--
-- Money is integer paisa everywhere (shown as taka in the admin panel). Days are Asia/Dhaka days.
--
-- Sources
--   live   public.cash_ledger     charge (Guest spend, negative), earning, platform (user_id null),
--                                 bonus, deposit, adjustment, withdrawal (negative reserve), refund
--          public.cash_requests  withdrawal requests; status 'paid' + reviewed_at = payout sent
--          public.cash_dispatches instant session paid_seconds (for direct service expense)
--          public.cash_wallets   current balances
--   optional (used only when the schema exists, otherwise 0):
--          growth.reward_ledger / growth.reward_settings  V3 rewards (supabase/sandbox/v3/003)
--          booking.settlements / dues / due_recoveries / money_events  booking backend
--          (contract agreed with the booking thread: supabase/sandbox/migrations/20261216010000_booking_backend.sql)
--          admin_core.kyc_requests  KYC status (20261214020000_admin_operations.sql)
--
-- Ledger classification (no new rule, only labels):
--   refund whose source is a withdrawal request   -> payout returned to the Listener (live admin_review_cash reject)
--   refund otherwise                              -> Guest refund
--   bonus whose source is a growth.reward_ledger id -> V3 reward released to wallet
--   bonus otherwise                               -> live monthly gift (admin_cash_bonus_round)
--   adjustment matching a booking money event (source + ledger_kind) -> booking penalty / due recovery / reversal
--   adjustment otherwise                          -> admin wallet credit (live admin_adjust_cash, Guest only)
--
-- 20% view (V3 section 07, decision D5): contribution = Guest spend - Guest refund - Listener earning
-- - direct service expense (paid minutes x admin-set per-minute expense). Reward limit = positive
-- contribution x referral_share_bps / 10000 (2000 = 20%). Reward cost = V3 rewards created in the period, not reversed.
--
-- New permissions (GK rule: finance/report is a separate permission):
--   finance.read    open the Reports page (owner, finance, viewer)
--   finance.export  download CSV, audit logged (owner, finance)

create or replace function admin_core.role_permissions(p_role text) returns text[]
language sql immutable set search_path to '' as $$
  select case p_role
    when 'owner' then array['users.read', 'users.manage', 'rates.read', 'rates.manage', 'notices.manage',
                            'flags.manage', 'settings.manage', 'audit.read', 'staff.manage',
                            'rewards.read', 'rewards.manage',
                            'bookings.read', 'bookings.manage', 'kyc.read', 'kyc.manage',
                            'payouts.read', 'payouts.manage', 'wallet.adjust',
                            'finance.read', 'finance.export']
    when 'operations' then array['users.read', 'users.manage', 'rates.read', 'notices.manage',
                                 'flags.manage', 'settings.manage', 'audit.read', 'rewards.read',
                                 'bookings.read', 'bookings.manage', 'kyc.read', 'kyc.manage', 'payouts.read']
    when 'finance' then array['users.read', 'rates.read', 'rates.manage', 'audit.read',
                              'rewards.read', 'rewards.manage',
                              'bookings.read', 'kyc.read', 'payouts.read', 'payouts.manage', 'wallet.adjust',
                              'finance.read', 'finance.export']
    when 'support' then array['users.read', 'rates.read', 'bookings.read']
    when 'viewer' then array['users.read', 'rates.read', 'audit.read', 'rewards.read',
                             'bookings.read', 'kyc.read', 'payouts.read', 'finance.read']
    else array[]::text[]
  end;
$$;
revoke all on function admin_core.role_permissions(text) from public, anon, authenticated;

-- Range check shared by the report functions. Returns [start, end) as timestamptz in Dhaka time.
create function admin_core.finance_range(p_from date, p_to date, p_max_days integer)
returns table(range_start timestamptz, range_end timestamptz)
language plpgsql stable set search_path to '' as $$
declare
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if p_from is null or p_to is null or p_from < date '2020-01-01' or p_to > v_today
     or p_from > p_to or p_to - p_from + 1 > p_max_days then
    raise exception 'Invalid date range' using errcode = '22023';
  end if;
  range_start := p_from::timestamp at time zone 'Asia/Dhaka';
  range_end := (p_to + 1)::timestamp at time zone 'Asia/Dhaka';
  return next;
end;
$$;
revoke all on function admin_core.finance_range(date, date, integer) from public, anon, authenticated;

-- Optional sources as SQL fragments, so the report works before V3 / booking are applied.
create function admin_core.finance_sources(out reward_ids text, out booking_sources text, out expense_per_minute bigint,
                                           out share_bps integer)
language plpgsql stable security definer set search_path to '' as $$
begin
  reward_ids := case when to_regclass('growth.reward_ledger') is not null
    then 'select id from growth.reward_ledger' else 'select null::uuid as id where false' end;
  booking_sources := case when to_regclass('booking.money_events') is not null
    then 'select source, ledger_kind from booking.money_events' else 'select null::uuid as source, null::text as ledger_kind where false' end;
  expense_per_minute := 0;
  share_bps := 2000;
  if to_regclass('growth.reward_settings') is not null then
    execute 'select direct_expense_per_minute_paisa::bigint, referral_share_bps from growth.reward_settings limit 1'
      into expense_per_minute, share_bps;
  end if;
  expense_per_minute := coalesce(expense_per_minute, 0);
  share_bps := coalesce(share_bps, 2000);
end;
$$;
revoke all on function admin_core.finance_sources() from public, anon, authenticated;

-- Daily or monthly report ----------------------------------------------------------------------

create function public.admin_finance_report(p_from date, p_to date, p_bucket text default 'day')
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
             exists (select 1 from public.cash_requests q where q.id = l.source and q.kind = 'withdrawal') as from_withdrawal,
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
        from public.cash_requests q
       where q.kind = 'withdrawal' and q.status = 'paid' and q.reviewed_at >= $1 and q.reviewed_at < $2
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

create function public.admin_finance_summary(p_from date, p_to date)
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
      'payout_pending_paisa', (select coalesce(sum(q.paisa), 0)::bigint from public.cash_requests q
                                where q.kind = 'withdrawal' and q.status in ('pending', 'approved')),
      'payout_pending_count', (select count(*) from public.cash_requests q
                                where q.kind = 'withdrawal' and q.status in ('pending', 'approved')),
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

create function public.admin_finance_settlement(p_from date, p_to date)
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
      select q.user_id, sum(q.paisa)::bigint as paisa from public.cash_requests q
       where q.kind = 'withdrawal' and q.status = 'paid' and q.reviewed_at >= $1 and q.reviewed_at < $2 group by 1
    ),
    pending as (
      select q.user_id, sum(q.paisa)::bigint as paisa from public.cash_requests q
       where q.kind = 'withdrawal' and q.status in ('pending', 'approved') group by 1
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

-- CSV export audit (the CSV itself is built in the browser from the read functions above) --------

create function public.admin_finance_log_export(p_report text, p_from date, p_to date, p_rows integer)
returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('finance.export');
begin
  if p_report is null or p_report not in ('daily', 'monthly', 'settlement', 'summary') then
    raise exception 'Invalid report' using errcode = '22023';
  end if;
  perform admin_core.finance_range(p_from, p_to, 1100);
  if p_rows is null or p_rows < 0 or p_rows > 100000 then
    raise exception 'Invalid row count' using errcode = '22023';
  end if;
  perform admin_core.write_audit(actor, 'finance.export', 'report', p_report, 'CSV export', null,
    jsonb_build_object('from', p_from, 'to', p_to, 'rows', p_rows), 'rpc');
end;
$$;

revoke all on function public.admin_finance_report(date, date, text) from public, anon;
revoke all on function public.admin_finance_summary(date, date) from public, anon;
revoke all on function public.admin_finance_settlement(date, date) from public, anon;
revoke all on function public.admin_finance_log_export(text, date, date, integer) from public, anon;
grant execute on function public.admin_finance_report(date, date, text) to authenticated;
grant execute on function public.admin_finance_summary(date, date) to authenticated;
grant execute on function public.admin_finance_settlement(date, date) to authenticated;
grant execute on function public.admin_finance_log_export(text, date, date, integer) to authenticated;
