-- 72: Main Account detail pages for Platform income and All expenses. New read-only functions; nothing existing is changed.
-- Totals use exactly the same rules as admin_account_overview (67/69). Safe to run more than once. Rollback: 72_account_details_rollback.sql
-- Internal: the Test purpose / Bonus replay of 69, but returning one row per spend event in the period.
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
revoke all on function mainacct.test_spend_events(date, date) from public, anon, authenticated;

-- Platform income: per source totals + the entries, newest first.
create or replace function public.admin_account_income_list(p_from date, p_to date, p_source text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare a timestamptz := mainacct.dstart(p_from); b timestamptz := mainacct.dstart(p_to + 1); res jsonb;
begin
  perform admin_core.require('finance.read');
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1100 then raise exception 'Bad date range' using errcode = '22023'; end if;
  with e as (
    select 'c' || l.id::text as eid, l.created_at as at, l.paisa::bigint as paisa, l.note, l.source, l.id as lid,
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

-- All expenses: per type totals + the entries, newest first.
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
           i.title as name, coalesce(c.name, '') as cat, p.note, p.paid_paisa::bigint as paisa, null::text as ref, p.paid_on as day
      from mainacct.monthly_payments p join mainacct.monthly_items i on i.id = p.item_id left join mainacct.categories c on c.id = i.category_id
     where p.paid_on between p_from and p_to
    union all
    select 'd' || d.id::text, 'daily', mainacct.dstart(d.spent_on) + (d.created_at - date_trunc('day', d.created_at)),
           coalesce(c.name, 'Daily expense'), coalesce(c.name, ''), d.note, d.amount_paisa::bigint, d.id::text, d.spent_on
      from mainacct.daily_expenses d left join mainacct.categories c on c.id = d.category_id
     where d.deleted_at is null and d.spent_on between p_from and p_to
    union all
    select 't' || v.typ || v.ledger_id::text || v.paisa::text, v.typ, v.at,
           case v.typ when 'test' then 'Test purpose' else 'Bonus' end, coalesce(pr.nickname, ''), v.note, v.paisa, null, (v.at at time zone 'Asia/Dhaka')::date
      from mainacct.test_spend_events(p_from, p_to) v left join public.profiles pr on pr.id = v.user_id
  ), types as (select typ, sum(paisa)::bigint as p from e group by typ),
  pg as (
    select * from e where p_type is null or typ = p_type
     order by at desc, eid desc
     limit least(greatest(coalesce(p_limit, 50), 0), 200) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object('from', p_from, 'to', p_to,
    'total', coalesce((select sum(p) from types), 0) + (t->>'expense')::bigint + (t->>'reward_cost')::bigint + (t->>'gift')::bigint,
    'by_type', jsonb_build_object(
       'monthly', coalesce((select p from types where typ = 'monthly'), 0), 'daily', coalesce((select p from types where typ = 'daily'), 0),
       'test', coalesce((select p from types where typ = 'test'), 0), 'bonus', coalesce((select p from types where typ = 'bonus'), 0),
       'direct_cost', (t->>'expense')::bigint, 'rewards', (t->>'reward_cost')::bigint, 'gifts', (t->>'gift')::bigint),
    'count', (select count(*) from e where p_type is null or typ = p_type),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', pg.eid, 'type', pg.typ, 'name', pg.name, 'who', pg.cat, 'note', pg.note, 'paisa', pg.paisa,
        'at', pg.at, 'day', pg.day, 'ref', pg.ref) order by pg.at desc, pg.eid desc) from pg), '[]'::jsonb))
  into res;
  return res;
end $function$;

revoke all on function public.admin_account_income_list(date, date, text, integer, integer) from public, anon;
revoke all on function public.admin_account_expense_list(date, date, text, integer, integer) from public, anon;
grant execute on function public.admin_account_income_list(date, date, text, integer, integer) to authenticated;
grant execute on function public.admin_account_expense_list(date, date, text, integer, integer) to authenticated;
