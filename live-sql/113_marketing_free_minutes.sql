-- 113: Free minutes shown as a Marketing expense in Main Account (display only).
-- What the platform pays Listeners for free minutes (daily free minute, admin free offers, web visitors) was hidden inside Platform income as a minus.
-- Now Platform income is the real income (before free minutes) and the same amount is an expense "Marketing purpose" (Free minutes). Net profit does not change.
-- No wallet, ledger, billing or session function is changed. Rebuilds the Main Account functions from 67/69/72 (live definitions were checked identical before this file was written).
-- Safe to run more than once. Rollback: 113_marketing_free_minutes_rollback.sql

-- Free-minute cost of one call: the Listener earning that is not backed by paid seconds. Friendly sessions have none.
create or replace function mainacct.free_cost_of(p_source uuid) returns bigint
language sql stable set search_path to '' as $$
  select coalesce((select greatest(0, coalesce((select sum(e.paisa) from public.cash_ledger e where e.source = d.id and e.kind = 'earning'), 0)
                                      - (coalesce(d.paid_seconds, 0)::bigint * d.listener_paisa + 30) / 60)
                     from public.cash_dispatches d where d.id = p_source and d.state = 'closed' and d.fs_session_id is null), 0)::bigint
$$;

-- One row per call with free minutes, dated like its platform ledger row (so every period nets to zero).
create or replace function mainacct.free_minutes(p_from timestamptz, p_to timestamptz)
returns table(source uuid, at timestamptz, guest_id uuid, listener_id uuid, media text, kind text, free_seconds int, cost bigint)
language sql stable set search_path to '' as $$
  select l.source, l.created_at, d.caller_id, d.listener_id, d.media,
         case when d.free_offer_id is not null then 'Free offer' else 'Daily free minute' end,
         case when d.media_at is null then 0
              else case when d.free_offer_id is not null then coalesce(d.free_offer_seconds, e.el) else least(e.el, coalesce(d.free_seconds, 0)) end end,
         c.cost
    from public.cash_ledger l
    join public.cash_dispatches d on d.id = l.source
    cross join lateral (select mainacct.free_cost_of(d.id) as cost) c
    cross join lateral (select greatest(0, floor(extract(epoch from least(d.closed_at, d.stop_at) - d.media_at))::int) as el) e
   where l.kind = 'platform' and l.note = 'প্ল্যাটফর্মের অংশ' and l.created_at >= p_from and l.created_at < p_to
     and d.fs_session_id is null and c.cost > 0
$$;
revoke all on function mainacct.free_cost_of(uuid) from public, anon, authenticated;
revoke all on function mainacct.free_minutes(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.admin_account_test_spend(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare a timestamptz := mainacct.dstart(p_from); b timestamptz := mainacct.dstart(p_to + 1);
  rec record; cur uuid; R bigint := 0; U bigint := 0; BN bigint := 0; T bigint := 0;
  sr bigint[] := '{}'; su bigint[] := '{}'; sb bigint[] := '{}'; st bigint[] := '{}'; sl numeric[] := '{}'; sp numeric[] := '{}';
  amt bigint; x bigint; n int; lr numeric; pr numeric; inr boolean; k bigint; tback bigint; bback bigint; k2 bigint; k3 bigint; tkn bigint;
  spent numeric := 0; lpart numeric := 0; ppart numeric := 0; bspent numeric := 0; blpart numeric := 0; bppart numeric := 0;
  reset_back bigint := 0; bonus_reset bigint := 0; lbonus bigint := 0; unspent bigint := 0; bunspent bigint := 0; unsorted bigint := 0;
begin
  perform admin_core.require('finance.read');
  for rec in
    select l.user_id, l.id, l.kind, l.paisa, l.note, l.created_at, t.tag, pr.role,
      (select greatest(e.paisa - mainacct.free_cost_of(e.source), 0) from public.cash_ledger e where l.kind = 'charge' and e.kind = 'earning' and e.source = l.source) earn,
      (select q.paisa + mainacct.free_cost_of(q.source) from public.cash_ledger q where l.kind = 'charge' and q.kind = 'platform' and q.source = l.source) plat,
      (l.kind = 'refund' and exists (select 1 from public.cash_requests w where w.id = l.source and w.kind = 'withdrawal')) wd_back
    from public.cash_ledger l left join mainacct.adjustment_tags t on t.ledger_id = l.id left join public.profiles pr on pr.id = l.user_id
    where l.kind <> 'platform' and l.user_id in (select c.user_id from public.cash_ledger c where c.kind = 'adjustment' and c.paisa > 0 and c.note not like 'বুকিং%')
    order by l.user_id, l.id
  loop
    if cur is distinct from rec.user_id then
      if cur is not null then unspent := unspent + T; bunspent := bunspent + BN; unsorted := unsorted + U; end if;
      cur := rec.user_id; R := 0; U := 0; BN := 0; T := 0; sr := '{}'; su := '{}'; sb := '{}'; st := '{}'; sl := '{}'; sp := '{}';
    end if;
    inr := rec.created_at >= a and rec.created_at < b;
    if rec.kind in ('deposit', 'earning', 'bonus') then R := R + rec.paisa;
    elsif rec.kind = 'adjustment' and rec.paisa > 0 and rec.note not like 'বুকিং%' then
      if rec.tag = 'test' then T := T + rec.paisa;
      elsif rec.tag = 'bkash' then R := R + rec.paisa;
      elsif rec.tag = 'bonus' then
        if rec.role = 'b' then R := R + rec.paisa; if inr then lbonus := lbonus + rec.paisa; end if;   -- a Listener can withdraw it: expense in full when given
        else BN := BN + rec.paisa; end if;
      else U := U + rec.paisa; end if;
    elsif rec.kind = 'adjustment' then   -- reset / removal / booking deduction: test, then bonus, then untagged, then real
      amt := -rec.paisa; x := least(T, amt); T := T - x; amt := amt - x; if inr and rec.note not like 'বুকিং%' then reset_back := reset_back + x; end if;
      x := least(BN, amt); BN := BN - x; amt := amt - x; if inr and rec.note not like 'বুকিং%' then bonus_reset := bonus_reset + x; end if;
      x := least(U, amt); U := U - x; amt := amt - x; x := least(R, amt); R := R - x;
    elsif rec.kind = 'withdrawal' then   -- real first, not an expense
      amt := -rec.paisa; x := least(R, amt); R := R - x; amt := amt - x; x := least(U, amt); U := U - x; amt := amt - x;
      x := least(BN, amt); BN := BN - x; amt := amt - x; x := least(T, amt); T := T - x;
    elsif rec.kind = 'refund' then
      if rec.wd_back then R := R + rec.paisa;
      else
        amt := rec.paisa; n := coalesce(array_length(sr, 1), 0);
        while amt > 0 and n > 0 loop
          x := least(amt, sr[n] + su[n] + sb[n] + st[n]);
          tback := least(x, st[n]); st[n] := st[n] - tback; T := T + tback; x := x - tback;
          bback := least(x, sb[n]); sb[n] := sb[n] - bback; BN := BN + bback; x := x - bback;
          k2 := least(x, su[n]); su[n] := su[n] - k2; U := U + k2; x := x - k2;
          k3 := least(x, sr[n]); sr[n] := sr[n] - k3; R := R + k3;
          if inr and tback > 0 then spent := spent - tback; lpart := lpart - tback * sl[n]; ppart := ppart - tback * sp[n]; end if;
          if inr and bback > 0 then bspent := bspent - bback; blpart := blpart - bback * sl[n]; bppart := bppart - bback * sp[n]; end if;
          amt := amt - (tback + bback + k2 + k3);
          if sr[n] + su[n] + sb[n] + st[n] = 0 then sr := sr[1:n-1]; su := su[1:n-1]; sb := sb[1:n-1]; st := st[1:n-1]; sl := sl[1:n-1]; sp := sp[1:n-1]; n := n - 1; else exit; end if;
        end loop;
        if amt > 0 then R := R + amt; end if;
      end if;
    elsif rec.kind = 'charge' then
      amt := -rec.paisa;
      x := least(R, amt); R := R - x; k := x; amt := amt - x;
      x := least(U, amt); U := U - x; amt := amt - x; k2 := x;
      x := least(BN, amt); BN := BN - x; amt := amt - x; k3 := x;
      tkn := least(T, amt); T := T - tkn;
      sr := sr || k; su := su || k2; sb := sb || k3; st := st || tkn;
      lr := case when rec.earn is not null then rec.earn::numeric / (-rec.paisa) else 0 end; pr := case when rec.plat is not null then rec.plat::numeric / (-rec.paisa) else 0 end;
      sl := sl || lr; sp := sp || pr;
      if inr and tkn > 0 then spent := spent + tkn; lpart := lpart + tkn * lr; ppart := ppart + tkn * pr; end if;
      if inr and k3 > 0 then bspent := bspent + k3; blpart := blpart + k3 * lr; bppart := bppart + k3 * pr; end if;
      if array_length(sr, 1) > 500 then sr := sr[2:]; su := su[2:]; sb := sb[2:]; st := st[2:]; sl := sl[2:]; sp := sp[2:]; end if;
    end if;
  end loop;
  if cur is not null then unspent := unspent + T; bunspent := bunspent + BN; unsorted := unsorted + U; end if;
  return jsonb_build_object('test_spent', round(spent)::bigint, 'listener_part', round(lpart)::bigint, 'platform_part', round(ppart)::bigint,
    'other_part', round(spent - lpart - ppart)::bigint, 'test_unspent', unspent, 'untagged_unspent', unsorted, 'reset_taken_back', reset_back,
    'bonus_spent', round(bspent)::bigint, 'bonus_listener_part', round(blpart)::bigint, 'bonus_platform_part', round(bppart)::bigint,
    'bonus_other_part', round(bspent - blpart - bppart)::bigint, 'bonus_unspent', bunspent, 'bonus_reset_taken_back', bonus_reset, 'bonus_to_listeners', lbonus);
end $$;

create or replace function mainacct.test_spend_events(p_from date, p_to date) returns table(typ text, ledger_id bigint, user_id uuid, at timestamptz, paisa bigint, note text)
language plpgsql stable security definer set search_path to '' as $$
#variable_conflict use_column
declare a timestamptz := mainacct.dstart(p_from); b timestamptz := mainacct.dstart(p_to + 1);
  rec record; cur uuid; R bigint := 0; U bigint := 0; BN bigint := 0; T bigint := 0;
  sr bigint[] := '{}'; su bigint[] := '{}'; sb bigint[] := '{}'; st bigint[] := '{}'; sl numeric[] := '{}'; sp numeric[] := '{}';
  amt bigint; x bigint; n int; lr numeric; pr numeric; inr boolean; k bigint; tback bigint; bback bigint; k2 bigint; k3 bigint; tkn bigint;
  spent numeric := 0; lpart numeric := 0; ppart numeric := 0; bspent numeric := 0; blpart numeric := 0; bppart numeric := 0;
  reset_back bigint := 0; bonus_reset bigint := 0; lbonus bigint := 0; unspent bigint := 0; bunspent bigint := 0; unsorted bigint := 0;
begin
  for rec in
    select l.user_id, l.id, l.kind, l.paisa, l.note, l.created_at, t.tag, pr.role,
      (select greatest(e.paisa - mainacct.free_cost_of(e.source), 0) from public.cash_ledger e where l.kind = 'charge' and e.kind = 'earning' and e.source = l.source) earn,
      (select q.paisa + mainacct.free_cost_of(q.source) from public.cash_ledger q where l.kind = 'charge' and q.kind = 'platform' and q.source = l.source) plat,
      (l.kind = 'refund' and exists (select 1 from public.cash_requests w where w.id = l.source and w.kind = 'withdrawal')) wd_back
    from public.cash_ledger l left join mainacct.adjustment_tags t on t.ledger_id = l.id left join public.profiles pr on pr.id = l.user_id
    where l.kind <> 'platform' and l.user_id in (select c.user_id from public.cash_ledger c where c.kind = 'adjustment' and c.paisa > 0 and c.note not like 'বুকিং%')
    order by l.user_id, l.id
  loop
    if cur is distinct from rec.user_id then
      if cur is not null then unspent := unspent + T; bunspent := bunspent + BN; unsorted := unsorted + U; end if;
      cur := rec.user_id; R := 0; U := 0; BN := 0; T := 0; sr := '{}'; su := '{}'; sb := '{}'; st := '{}'; sl := '{}'; sp := '{}';
    end if;
    inr := rec.created_at >= a and rec.created_at < b;
    if rec.kind in ('deposit', 'earning', 'bonus') then R := R + rec.paisa;
    elsif rec.kind = 'adjustment' and rec.paisa > 0 and rec.note not like 'বুকিং%' then
      if rec.tag = 'test' then T := T + rec.paisa;
      elsif rec.tag = 'bkash' then R := R + rec.paisa;
      elsif rec.tag = 'bonus' then
        if rec.role = 'b' then R := R + rec.paisa; if inr then lbonus := lbonus + rec.paisa; return query select 'bonus'::text, rec.id, rec.user_id, rec.created_at, rec.paisa, 'Bonus given to a Listener'::text; end if;   -- a Listener can withdraw it: expense in full when given
        else BN := BN + rec.paisa; end if;
      else U := U + rec.paisa; end if;
    elsif rec.kind = 'adjustment' then   -- reset / removal / booking deduction: test, then bonus, then untagged, then real
      amt := -rec.paisa; x := least(T, amt); T := T - x; amt := amt - x; if inr and rec.note not like 'বুকিং%' then reset_back := reset_back + x; end if;
      x := least(BN, amt); BN := BN - x; amt := amt - x; if inr and rec.note not like 'বুকিং%' then bonus_reset := bonus_reset + x; end if;
      x := least(U, amt); U := U - x; amt := amt - x; x := least(R, amt); R := R - x;
    elsif rec.kind = 'withdrawal' then   -- real first, not an expense
      amt := -rec.paisa; x := least(R, amt); R := R - x; amt := amt - x; x := least(U, amt); U := U - x; amt := amt - x;
      x := least(BN, amt); BN := BN - x; amt := amt - x; x := least(T, amt); T := T - x;
    elsif rec.kind = 'refund' then
      if rec.wd_back then R := R + rec.paisa;
      else
        amt := rec.paisa; n := coalesce(array_length(sr, 1), 0);
        while amt > 0 and n > 0 loop
          x := least(amt, sr[n] + su[n] + sb[n] + st[n]);
          tback := least(x, st[n]); st[n] := st[n] - tback; T := T + tback; x := x - tback;
          bback := least(x, sb[n]); sb[n] := sb[n] - bback; BN := BN + bback; x := x - bback;
          k2 := least(x, su[n]); su[n] := su[n] - k2; U := U + k2; x := x - k2;
          k3 := least(x, sr[n]); sr[n] := sr[n] - k3; R := R + k3;
          if inr and tback > 0 then return query select 'test'::text, rec.id, rec.user_id, rec.created_at, -tback, 'Refund taken back'::text; spent := spent - tback; lpart := lpart - tback * sl[n]; ppart := ppart - tback * sp[n]; end if;
          if inr and bback > 0 then return query select 'bonus'::text, rec.id, rec.user_id, rec.created_at, -bback, 'Refund taken back'::text; bspent := bspent - bback; blpart := blpart - bback * sl[n]; bppart := bppart - bback * sp[n]; end if;
          amt := amt - (tback + bback + k2 + k3);
          if sr[n] + su[n] + sb[n] + st[n] = 0 then sr := sr[1:n-1]; su := su[1:n-1]; sb := sb[1:n-1]; st := st[1:n-1]; sl := sl[1:n-1]; sp := sp[1:n-1]; n := n - 1; else exit; end if;
        end loop;
        if amt > 0 then R := R + amt; end if;
      end if;
    elsif rec.kind = 'charge' then
      amt := -rec.paisa;
      x := least(R, amt); R := R - x; k := x; amt := amt - x;
      x := least(U, amt); U := U - x; amt := amt - x; k2 := x;
      x := least(BN, amt); BN := BN - x; amt := amt - x; k3 := x;
      tkn := least(T, amt); T := T - tkn;
      sr := sr || k; su := su || k2; sb := sb || k3; st := st || tkn;
      lr := case when rec.earn is not null then rec.earn::numeric / (-rec.paisa) else 0 end; pr := case when rec.plat is not null then rec.plat::numeric / (-rec.paisa) else 0 end;
      sl := sl || lr; sp := sp || pr;
      if inr and tkn > 0 then return query select 'test'::text, rec.id, rec.user_id, rec.created_at, tkn, rec.note; spent := spent + tkn; lpart := lpart + tkn * lr; ppart := ppart + tkn * pr; end if;
      if inr and k3 > 0 then return query select 'bonus'::text, rec.id, rec.user_id, rec.created_at, k3, rec.note; bspent := bspent + k3; blpart := blpart + k3 * lr; bppart := bppart + k3 * pr; end if;
      if array_length(sr, 1) > 500 then sr := sr[2:]; su := su[2:]; sb := sb[2:]; st := st[2:]; sl := sl[2:]; sp := sp[2:]; end if;
    end if;
  end loop;
  if cur is not null then unspent := unspent + T; bunspent := bunspent + BN; unsorted := unsorted + U; end if;
  return;
end $$;

create or replace function public.admin_account_overview(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  a timestamptz := mainacct.dstart(p_from); b timestamptz := mainacct.dstart(p_to + 1);
  inc jsonb; fm bigint := 0; plat bigint; adv bigint := 0; adm_add bigint; adm_rem bigint; ts jsonb; tp bigint; bp bigint; s jsonb; t jsonb; paid_m bigint; daily bigint; own jsonb;
  ref bigint; known bigint; w_g bigint; w_l bigint; w_all bigint; pend jsonb; due bigint := 0; held bigint := 0;
begin
  perform admin_core.require('finance.read');
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1100 then raise exception 'Bad date range' using errcode = '22023'; end if;
  select jsonb_build_object(
    'calls', coalesce(sum(paisa) filter (where note = 'প্ল্যাটফর্মের অংশ'), 0),
    'booking', coalesce(sum(paisa) filter (where note = 'বুকিং: প্ল্যাটফর্মের অংশ'), 0),
    'penalty', coalesce(sum(paisa) filter (where note like 'বুকিং নো-শো জরিমানা%' or note = 'বুকিং জরিমানার বাকি আদায়'), 0),
    'chat', coalesce(sum(paisa) filter (where note = 'চ্যাট মেসেজ (প্ল্যাটফর্ম)'), 0),
    'video_chat', coalesce(sum(paisa) filter (where note like 'ভিডিও কল চ্যাট মেসেজ%'), 0),
    'sms_gift', coalesce(sum(paisa) filter (where note like 'এসএমএস উপহার%'), 0),
    'story', coalesce(sum(paisa) filter (where note like 'সবাই মিলে গল্প%'), 0),
    'referral', coalesce(sum(paisa) filter (where note like 'রেফার বোনাস%'), 0)), coalesce(sum(paisa), 0)
  into inc, plat from public.cash_ledger where kind = 'platform' and created_at >= a and created_at < b;
  known := (select coalesce(sum(v::bigint), 0) from jsonb_each_text(inc) e(k, v));
  inc := inc || jsonb_build_object('other', plat - known);
  select coalesce(sum(f.cost), 0) into fm from mainacct.free_minutes(a, b) f;   -- what the platform paid Listeners for free minutes
  inc := jsonb_set(inc, '{calls}', to_jsonb((inc->>'calls')::bigint + fm));
  if to_regclass('public.booking_ledger') is not null then
    select coalesce(sum(amount_paisa), 0) into adv from public.booking_ledger where kind = 'platform_revenue' and created_at >= a and created_at < b;
  end if;
  select coalesce(sum(paisa) filter (where paisa > 0), 0), coalesce(sum(paisa) filter (where paisa < 0), 0) into adm_add, adm_rem
    from public.cash_ledger where kind = 'adjustment' and note not like 'বুকিং%' and created_at >= a and created_at < b;
  s := public.admin_finance_summary(p_from, p_to); t := s->'totals';
  ts := public.admin_account_test_spend(p_from, p_to); tp := (ts->>'test_spent')::bigint; bp := (ts->>'bonus_spent')::bigint + (ts->>'bonus_to_listeners')::bigint;
  select coalesce(sum(paid_paisa), 0) into paid_m from mainacct.monthly_payments where paid_on between p_from and p_to;
  select coalesce(sum(amount_paisa), 0) into daily from mainacct.daily_expenses where deleted_at is null and spent_on between p_from and p_to;
  select coalesce(sum(w.balance_paisa) filter (where p.role = 'a'), 0), coalesce(sum(w.balance_paisa) filter (where p.role = 'b'), 0), coalesce(sum(w.balance_paisa), 0)
    into w_g, w_l, w_all from public.cash_wallets w left join public.profiles p on p.id = w.user_id;
  select jsonb_build_object('web_paisa', coalesce(sum(paisa) filter (where origin = 'live'), 0), 'web_count', count(*) filter (where origin = 'live'),
    'app_paisa', coalesce(sum(paisa) filter (where origin = 'native'), 0), 'app_count', count(*) filter (where origin = 'native'))
    into pend from admin_core.withdrawal_requests where status in ('pending', 'approved');
  if to_regclass('booking.dues') is not null then execute 'select coalesce(sum(remaining_paisa),0)::bigint from booking.dues where status = ''open''' into due; end if;
  if to_regclass('growth.reward_ledger') is not null then execute 'select coalesce(sum(amount_paisa),0)::bigint from growth.reward_ledger where status = ''held''' into held; end if;
  return jsonb_build_object('from', p_from, 'to', p_to,
    'income', inc || jsonb_build_object('advance_booking', adv, 'free_minutes', fm, 'total', plat + adv + fm),
    'expenses', jsonb_build_object('direct_cost', (t->>'expense')::bigint, 'rewards', (t->>'reward_cost')::bigint,
       'gifts', (t->>'gift')::bigint, 'monthly_paid', paid_m, 'daily', daily, 'test_purpose', tp, 'bonus', bp, 'marketing', fm,
       'total', (t->>'expense')::bigint + (t->>'reward_cost')::bigint + (t->>'gift')::bigint + paid_m + daily + tp + bp + fm),
    'test', ts,
    'admin_balance', jsonb_build_object('added', adm_add, 'removed', adm_rem),
    'net_profit', plat + adv + fm - ((t->>'expense')::bigint + (t->>'reward_cost')::bigint + (t->>'gift')::bigint + paid_m + daily + tp + bp + fm),
    'owed', jsonb_build_object('listener_wallets', w_l, 'guest_wallets', w_g, 'other_wallets', w_all - w_g - w_l,
       'pending_withdrawals', pend, 'reward_held', held, 'dues_open', due,
       'total', w_all + (pend->>'web_paisa')::bigint + (pend->>'app_paisa')::bigint + held - due));
end $$;

create or replace function public.admin_account_income_list(p_from date, p_to date, p_source text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare a timestamptz := mainacct.dstart(p_from); b timestamptz := mainacct.dstart(p_to + 1); res jsonb;
begin
  perform admin_core.require('finance.read');
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1100 then raise exception 'Bad date range' using errcode = '22023'; end if;
  with e as (
    select 'c' || l.id::text as eid, l.created_at as at, (l.paisa + case when l.note = 'প্ল্যাটফর্মের অংশ' then mainacct.free_cost_of(l.source) else 0 end)::bigint as paisa, l.note, l.source, l.id as lid,
      case
        when l.note = 'প্ল্যাটফর্মের অংশ' then (select case when d.fs_session_id is not null then 'friendly' when d.media = 'video' then 'video_call' else 'audio_call' end
                                                  from public.cash_dispatches d where d.id = l.source)
        when l.note = 'বুকিং: প্ল্যাটফর্মের অংশ' then 'booking'
        when l.note like 'বুকিং নো-শো জরিমানা%' or l.note = 'বুকিং জরিমানার বাকি আদায়' then 'penalty'
        when l.note = 'চ্যাট মেসেজ (প্ল্যাটফর্ম)' then 'chat'
        when l.note like 'ভিডিও কল চ্যাট মেসেজ%' then 'video_chat'
        when l.note like 'এসএমএস উপহার%' then 'sms_gift'
        when l.note like 'সবাই মিলে গল্প%' then 'story'
        when l.note like 'রেফার বোনাস%' then 'referral'
        else 'other' end as src,
      null::uuid as guest_id
      from public.cash_ledger l where l.kind = 'platform' and l.created_at >= a and l.created_at < b
    union all
    select 'b' || x.id::text, x.created_at, x.amount_paisa::bigint, 'Advance booking', null::uuid, null::bigint, 'advance_booking', x.user_id
      from public.booking_ledger x where to_regclass('public.booking_ledger') is not null and x.kind = 'platform_revenue' and x.created_at >= a and x.created_at < b
  ), e2 as (select e.*, coalesce(e.src, 'audio_call') as s from e),
  bysrc as (select s, sum(paisa)::bigint as p from e2 group by s),
  pg as (
    select * from e2 where p_source is null or s = p_source
     order by at desc, eid desc
     limit least(greatest(coalesce(p_limit, 50), 0), 200) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object('from', p_from, 'to', p_to,
    'total', coalesce((select sum(p) from bysrc), 0),
    'by_source', coalesce((select jsonb_object_agg(s, p) from bysrc), '{}'::jsonb),
    'count', (select count(*) from e2 where p_source is null or s = p_source),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', pg.eid, 'source', pg.s, 'note', pg.note, 'paisa', pg.paisa, 'at', pg.at,
        'guest', (select coalesce(pr.nickname, '') from public.profiles pr where pr.id = coalesce(pg.guest_id, (select c.user_id from public.cash_ledger c where c.source = pg.source and c.kind = 'charge' limit 1))),
        'listener', (select coalesce(pr.nickname, '') from public.profiles pr where pr.id = (select c.user_id from public.cash_ledger c where c.source = pg.source and c.kind = 'earning' limit 1)))
        order by pg.at desc, pg.eid desc) from pg), '[]'::jsonb))
  into res;
  return res;
end $function$;

create or replace function public.admin_account_expense_list(p_from date, p_to date, p_type text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare s jsonb; t jsonb; res jsonb;
begin
  perform admin_core.require('finance.read');
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1100 then raise exception 'Bad date range' using errcode = '22023'; end if;
  s := public.admin_finance_summary(p_from, p_to); t := s->'totals';
  with e as (
    select 'm' || p.item_id::text || p.month::text as eid, 'monthly'::text as typ, mainacct.dstart(p.paid_on) + (p.created_at - date_trunc('day', p.created_at)) as at,
           i.title as name, coalesce(c.name, '') as cat, p.note, p.paid_paisa::bigint as paisa, null::text as ref, p.paid_on as day,
           null::text as guest, null::text as listener, null::text as media, null::int as secs
      from mainacct.monthly_payments p join mainacct.monthly_items i on i.id = p.item_id left join mainacct.categories c on c.id = i.category_id
     where p.paid_on between p_from and p_to
    union all
    select 'd' || d.id::text, 'daily', mainacct.dstart(d.spent_on) + (d.created_at - date_trunc('day', d.created_at)),
           coalesce(c.name, 'Daily expense'), coalesce(c.name, ''), d.note, d.amount_paisa::bigint, d.id::text, d.spent_on,
           null::text, null::text, null::text, null::int
      from mainacct.daily_expenses d left join mainacct.categories c on c.id = d.category_id
     where d.deleted_at is null and d.spent_on between p_from and p_to
    union all
    select 't' || v.typ || v.ledger_id::text || v.paisa::text, v.typ, v.at,
           case v.typ when 'test' then 'Test purpose' else 'Bonus' end, coalesce(pr.nickname, ''), v.note, v.paisa, null, (v.at at time zone 'Asia/Dhaka')::date,
           null::text, null::text, null::text, null::int
      from mainacct.test_spend_events(p_from, p_to) v left join public.profiles pr on pr.id = v.user_id
    union all
    select 'f' || f.source::text, 'marketing', f.at, 'Marketing purpose', 'Free minutes', f.kind, f.cost, f.source::text, (f.at at time zone 'Asia/Dhaka')::date,
           coalesce(g.nickname, ''), coalesce(li.nickname, ''), f.media, f.free_seconds
      from mainacct.free_minutes(mainacct.dstart(p_from), mainacct.dstart(p_to + 1)) f
      left join public.profiles g on g.id = f.guest_id left join public.profiles li on li.id = f.listener_id
  ), types as (select typ, sum(paisa)::bigint as p from e group by typ),
  pg as (
    select * from e where p_type is null or typ = p_type
     order by at desc, eid desc
     limit least(greatest(coalesce(p_limit, 50), 0), 200) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object('from', p_from, 'to', p_to,
    'total', coalesce((select sum(p) from types), 0) + (t->>'expense')::bigint + (t->>'reward_cost')::bigint + (t->>'gift')::bigint,
    'by_type', jsonb_build_object(
       'marketing', coalesce((select p from types where typ = 'marketing'), 0),
       'monthly', coalesce((select p from types where typ = 'monthly'), 0), 'daily', coalesce((select p from types where typ = 'daily'), 0),
       'test', coalesce((select p from types where typ = 'test'), 0), 'bonus', coalesce((select p from types where typ = 'bonus'), 0),
       'direct_cost', (t->>'expense')::bigint, 'rewards', (t->>'reward_cost')::bigint, 'gifts', (t->>'gift')::bigint),
    'count', (select count(*) from e where p_type is null or typ = p_type),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', pg.eid, 'type', pg.typ, 'name', pg.name, 'who', pg.cat, 'note', pg.note, 'paisa', pg.paisa,
        'at', pg.at, 'day', pg.day, 'ref', pg.ref, 'guest', pg.guest, 'listener', pg.listener, 'media', pg.media, 'seconds', pg.secs) order by pg.at desc, pg.eid desc) from pg), '[]'::jsonb))
  into res;
  return res;
end $function$;

create or replace function public.admin_account_trend() returns table(month date, income bigint, expenses bigint)
language plpgsql stable security definer set search_path to '' as $$
declare m0 date := (date_trunc('month', now() at time zone 'Asia/Dhaka') - interval '5 months')::date;
begin
  perform admin_core.require('finance.read');
  return query
  select g.m::date,
    (coalesce((select sum(l.paisa) from public.cash_ledger l where l.kind = 'platform' and l.created_at >= mainacct.dstart(g.m::date) and l.created_at < mainacct.dstart((g.m + interval '1 month')::date)), 0)
     + coalesce((select sum(f.cost) from mainacct.free_minutes(mainacct.dstart(g.m::date), mainacct.dstart((g.m + interval '1 month')::date)) f), 0))::bigint,
    (coalesce((select sum(p.paid_paisa) from mainacct.monthly_payments p where p.paid_on >= g.m::date and p.paid_on < (g.m + interval '1 month')::date), 0)
     + coalesce((select sum(d.amount_paisa) from mainacct.daily_expenses d where d.deleted_at is null and d.spent_on >= g.m::date and d.spent_on < (g.m + interval '1 month')::date), 0)
     + coalesce((select sum(f.cost) from mainacct.free_minutes(mainacct.dstart(g.m::date), mainacct.dstart((g.m + interval '1 month')::date)) f), 0))::bigint
  from generate_series(m0, m0 + interval '5 months', interval '1 month') g(m) order by 1;
end $$;

-- Small total for the Reports page note (free-minute cost already inside Platform share there).
create or replace function public.admin_account_marketing_total(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('finance.read');
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1100 then raise exception 'Bad date range' using errcode = '22023'; end if;
  return (select jsonb_build_object('cost', coalesce(sum(f.cost), 0), 'calls', count(*), 'seconds', coalesce(sum(f.free_seconds), 0))
            from mainacct.free_minutes(mainacct.dstart(p_from), mainacct.dstart(p_to + 1)) f);
end $$;

revoke all on function public.admin_account_marketing_total(date, date) from public, anon;
revoke all on function public.admin_account_overview(date, date) from public, anon;
revoke all on function public.admin_account_test_spend(date, date) from public, anon;
revoke all on function public.admin_account_trend() from public, anon;
revoke all on function public.admin_account_income_list(date, date, text, integer, integer) from public, anon;
revoke all on function public.admin_account_expense_list(date, date, text, integer, integer) from public, anon;
grant execute on function public.admin_account_marketing_total(date, date) to authenticated;
grant execute on function public.admin_account_overview(date, date) to authenticated;
grant execute on function public.admin_account_test_spend(date, date) to authenticated;
grant execute on function public.admin_account_trend() to authenticated;
grant execute on function public.admin_account_income_list(date, date, text, integer, integer) to authenticated;
grant execute on function public.admin_account_expense_list(date, date, text, integer, integer) to authenticated;
