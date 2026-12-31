-- SQL 69: third tag "Bonus" for admin-added balance. Additive on top of 67 + 68. Only replaces functions of 67; adds no table.
-- Guest bonus: expense at full amount when spent (order: real, untagged, bonus, test); unspent or reset = not an expense.
-- Bonus given to a Listener can be withdrawn: expense in full on the day it is given.
-- Rollback: 69_main_account_bonus_rollback.sql (keeps bonus tags; they just show as Not sorted yet in the old pages).
begin;
alter table mainacct.adjustment_tags drop constraint if exists adjustment_tags_tag_check;
alter table mainacct.adjustment_tags add constraint adjustment_tags_tag_check check (tag in ('bkash', 'test', 'bonus'));
create or replace function mainacct.set_tag(p_ledger bigint, p_tag text) returns void
language plpgsql security definer set search_path to '' as $$
declare old text; l record;
begin
  select id, user_id, paisa into l from public.cash_ledger where id = p_ledger and kind = 'adjustment' and paisa > 0 and note not like 'বুকিং%';
  if l.id is null then raise exception 'Not an admin-added balance entry' using errcode = '22023'; end if;
  if p_tag is not null and p_tag not in ('bkash', 'test', 'bonus') then raise exception 'Unknown tag' using errcode = '22023'; end if;
  select tag into old from mainacct.adjustment_tags where ledger_id = p_ledger;
  if p_tag is null then delete from mainacct.adjustment_tags where ledger_id = p_ledger;
  else insert into mainacct.adjustment_tags(ledger_id, tag, tagged_by) values (p_ledger, p_tag, auth.uid())
       on conflict (ledger_id) do update set tag = excluded.tag, tagged_by = auth.uid(), tagged_at = now(); end if;
  perform admin_core.write_audit(auth.uid(), 'account.balance_tag', 'account', p_ledger::text, null, jsonb_build_object('tag', old), jsonb_build_object('tag', p_tag, 'paisa', l.paisa, 'user', l.user_id), 'rpc');
end $$;

create or replace function public.admin_account_adjustments_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare a timestamptz := mainacct.dstart(p_from); b timestamptz := mainacct.dstart(p_to + 1);
begin perform admin_core.require('finance.read');
  return (select jsonb_build_object('bkash', coalesce(sum(l.paisa) filter (where t.tag = 'bkash'), 0), 'bkash_count', count(*) filter (where t.tag = 'bkash'),
    'test', coalesce(sum(l.paisa) filter (where t.tag = 'test'), 0), 'test_count', count(*) filter (where t.tag = 'test'),
    'untagged', coalesce(sum(l.paisa) filter (where t.tag is null), 0), 'untagged_count', count(*) filter (where t.tag is null),
    'bonus', coalesce(sum(l.paisa) filter (where t.tag = 'bonus'), 0), 'bonus_count', count(*) filter (where t.tag = 'bonus'),
    'total', coalesce(sum(l.paisa), 0), 'count', count(*))
    from public.cash_ledger l left join mainacct.adjustment_tags t on t.ledger_id = l.id
    where l.kind = 'adjustment' and l.paisa > 0 and l.note not like 'বুকিং%' and l.created_at >= a and l.created_at < b); end $$;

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
      (select e.paisa from public.cash_ledger e where l.kind = 'charge' and e.kind = 'earning' and e.source = l.source) earn,
      (select q.paisa from public.cash_ledger q where l.kind = 'charge' and q.kind = 'platform' and q.source = l.source) plat,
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

create or replace function public.admin_account_overview(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  a timestamptz := mainacct.dstart(p_from); b timestamptz := mainacct.dstart(p_to + 1);
  inc jsonb; plat bigint; adv bigint := 0; adm_add bigint; adm_rem bigint; ts jsonb; tp bigint; bp bigint; s jsonb; t jsonb; paid_m bigint; daily bigint; own jsonb;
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
    'income', inc || jsonb_build_object('advance_booking', adv, 'total', plat + adv),
    'expenses', jsonb_build_object('direct_cost', (t->>'expense')::bigint, 'rewards', (t->>'reward_cost')::bigint,
       'gifts', (t->>'gift')::bigint, 'monthly_paid', paid_m, 'daily', daily, 'test_purpose', tp, 'bonus', bp,
       'total', (t->>'expense')::bigint + (t->>'reward_cost')::bigint + (t->>'gift')::bigint + paid_m + daily + tp + bp),
    'test', ts,
    'admin_balance', jsonb_build_object('added', adm_add, 'removed', adm_rem),
    'net_profit', plat + adv - ((t->>'expense')::bigint + (t->>'reward_cost')::bigint + (t->>'gift')::bigint + paid_m + daily + tp + bp),
    'owed', jsonb_build_object('listener_wallets', w_l, 'guest_wallets', w_g, 'other_wallets', w_all - w_g - w_l,
       'pending_withdrawals', pend, 'reward_held', held, 'dues_open', due,
       'total', w_all + (pend->>'web_paisa')::bigint + (pend->>'app_paisa')::bigint + held - due));
end $$;
commit;
