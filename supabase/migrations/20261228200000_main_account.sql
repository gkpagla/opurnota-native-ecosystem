-- Main Account (admin). ADDITIVE ONLY: new schema "mainacct" + new admin_account_* functions.
-- Reads the live money ledger; never writes to wallets, ledger, billing, payouts. Rollback: 67_main_account_rollback.sql
-- Permissions: read = finance.read ; write expenses = finance.export (Owner + Finance by default).
begin;
create schema if not exists mainacct;

create table if not exists mainacct.categories (
  id serial primary key, name text not null unique check (length(btrim(name)) between 1 and 40),
  active boolean not null default true, created_at timestamptz not null default now());
insert into mainacct.categories(name) values ('Staff salary'),('Server'),('Ads / Marketing'),('SMS / OTP'),('Office rent'),('Support'),('Transport'),('Other')
  on conflict (name) do nothing;

create table if not exists mainacct.monthly_items (
  id uuid primary key default gen_random_uuid(), title text not null check (length(btrim(title)) between 1 and 80),
  category_id int references mainacct.categories(id), amount_paisa bigint not null check (amount_paisa > 0),
  due_day int not null check (due_day between 1 and 28), start_month date not null default date_trunc('month', now())::date,
  active boolean not null default true, created_by uuid, created_at timestamptz not null default now());
create table if not exists mainacct.monthly_payments (
  item_id uuid not null references mainacct.monthly_items(id), month date not null,
  paid_paisa bigint not null check (paid_paisa >= 0), paid_on date not null, note text, paid_by uuid,
  created_at timestamptz not null default now(), primary key (item_id, month));
create table if not exists mainacct.daily_expenses (
  id uuid primary key default gen_random_uuid(), spent_on date not null, amount_paisa bigint not null check (amount_paisa > 0),
  category_id int references mainacct.categories(id), note text, bill_path text check (bill_path is null or bill_path ~ '^daily/[0-9a-f-]{36}\.(jpg|png|webp)$'), created_by uuid, created_at timestamptz not null default now(),
  deleted_at timestamptz, deleted_reason text);
create index if not exists daily_expenses_on on mainacct.daily_expenses (spent_on) where deleted_at is null;
alter table mainacct.categories enable row level security; alter table mainacct.monthly_items enable row level security;
alter table mainacct.monthly_payments enable row level security; alter table mainacct.daily_expenses enable row level security;
revoke all on all tables in schema mainacct from public, anon, authenticated;
revoke all on all sequences in schema mainacct from public, anon, authenticated;

-- start of Dhaka day -> timestamptz
create or replace function mainacct.dstart(d date) returns timestamptz language sql immutable set search_path to '' as
$$ select (d::timestamp at time zone 'Asia/Dhaka') $$;

-- Overview / Profit & Loss / Money owed in one call. Computed only when the page opens.
create or replace function public.admin_account_overview(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  a timestamptz := mainacct.dstart(p_from); b timestamptz := mainacct.dstart(p_to + 1);
  inc jsonb; plat bigint; adv bigint := 0; adm_add bigint; adm_rem bigint; s jsonb; t jsonb; paid_m bigint; daily bigint; own jsonb;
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
       'gifts', (t->>'gift')::bigint, 'monthly_paid', paid_m, 'daily', daily,
       'total', (t->>'expense')::bigint + (t->>'reward_cost')::bigint + (t->>'gift')::bigint + paid_m + daily),
    'admin_balance', jsonb_build_object('added', adm_add, 'removed', adm_rem),
    'net_profit', plat + adv - ((t->>'expense')::bigint + (t->>'reward_cost')::bigint + (t->>'gift')::bigint + paid_m + daily),
    'owed', jsonb_build_object('listener_wallets', w_l, 'guest_wallets', w_g, 'other_wallets', w_all - w_g - w_l,
       'pending_withdrawals', pend, 'reward_held', held, 'dues_open', due,
       'total', w_all + (pend->>'web_paisa')::bigint + (pend->>'app_paisa')::bigint + held - due));
end $$;

-- Ledger check: wallets must equal the sum of all ledger rows except platform records (all time).
create or replace function public.admin_account_check() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare wal bigint; led bigint; bad int;
begin
  perform admin_core.require('finance.read');
  select coalesce(sum(balance_paisa), 0) into wal from public.cash_wallets;
  select coalesce(sum(paisa), 0) into led from public.cash_ledger where kind <> 'platform';
  select count(*) into bad from (select coalesce(w.user_id, l.user_id) u from public.cash_wallets w
    full join (select user_id, sum(paisa) s from public.cash_ledger where kind <> 'platform' and user_id is not null group by 1) l on l.user_id = w.user_id
    where coalesce(w.balance_paisa, 0) <> coalesce(l.s, 0)) x;
  return jsonb_build_object('wallets_paisa', wal, 'ledger_paisa', led, 'difference_paisa', wal - led, 'users_off', bad, 'ok', wal = led and bad = 0);
end $$;

create or replace function public.admin_account_categories() returns table(id int, name text)
language plpgsql stable security definer set search_path to '' as $$
begin perform admin_core.require('finance.read'); return query select c.id, c.name from mainacct.categories c where c.active order by c.id; end $$;
create or replace function public.admin_account_category_add(p_name text) returns int
language plpgsql security definer set search_path to '' as $$
declare v int; begin perform admin_core.require('finance.export');
  insert into mainacct.categories(name) values (btrim(p_name)) on conflict (name) do update set active = true returning id into v;
  perform admin_core.write_audit(auth.uid(), 'account.category_add', 'account', v::text, p_name, null, null, 'main-account'); return v; end $$;

-- Monthly items for one month with paid state
create or replace function public.admin_account_monthly(p_month date) returns table(
  id uuid, title text, category text, amount_paisa bigint, due_day int, active boolean, paid_paisa bigint, paid_on date, state text)
language plpgsql stable security definer set search_path to '' as $$
declare m date := date_trunc('month', p_month)::date; today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  perform admin_core.require('finance.read');
  return query select i.id, i.title, c.name, i.amount_paisa, i.due_day, i.active, p.paid_paisa, p.paid_on,
    case when p.item_id is not null then 'paid' when m + (i.due_day - 1) < today then 'overdue'
         when m + (i.due_day - 1) <= today + 3 then 'due_soon' else 'upcoming' end
  from mainacct.monthly_items i left join mainacct.categories c on c.id = i.category_id
  left join mainacct.monthly_payments p on p.item_id = i.id and p.month = m
  where i.start_month <= m and (i.active or p.item_id is not null) order by i.due_day, i.title;
end $$;
create or replace function public.admin_account_monthly_save(p_id uuid, p_title text, p_category int, p_amount bigint, p_due_day int, p_active boolean) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v uuid := p_id; begin perform admin_core.require('finance.export');
  if p_id is null then insert into mainacct.monthly_items(title, category_id, amount_paisa, due_day, created_by) values (btrim(p_title), p_category, p_amount, p_due_day, auth.uid()) returning id into v;
  else update mainacct.monthly_items set title = btrim(p_title), category_id = p_category, amount_paisa = p_amount, due_day = p_due_day, active = p_active where id = p_id; end if;
  perform admin_core.write_audit(auth.uid(), 'account.monthly_save', 'account', v::text, p_title, null, jsonb_build_object('amount_paisa', p_amount, 'due_day', p_due_day, 'active', p_active), 'main-account'); return v; end $$;
create or replace function public.admin_account_monthly_pay(p_item uuid, p_month date, p_paid_paisa bigint, p_paid_on date, p_note text) returns void
language plpgsql security definer set search_path to '' as $$
begin perform admin_core.require('finance.export');
  insert into mainacct.monthly_payments(item_id, month, paid_paisa, paid_on, note, paid_by) values (p_item, date_trunc('month', p_month)::date, p_paid_paisa, p_paid_on, p_note, auth.uid())
  on conflict (item_id, month) do update set paid_paisa = excluded.paid_paisa, paid_on = excluded.paid_on, note = excluded.note, paid_by = auth.uid();
  perform admin_core.write_audit(auth.uid(), 'account.monthly_pay', 'account', p_item::text, p_note, null, jsonb_build_object('month', p_month, 'paid_paisa', p_paid_paisa), 'main-account'); end $$;
create or replace function public.admin_account_monthly_unpay(p_item uuid, p_month date, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
begin perform admin_core.require('finance.export');
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Reason required' using errcode = '22023'; end if;
  delete from mainacct.monthly_payments where item_id = p_item and month = date_trunc('month', p_month)::date;
  perform admin_core.write_audit(auth.uid(), 'account.monthly_unpay', 'account', p_item::text, p_reason, null, jsonb_build_object('month', p_month), 'main-account'); end $$;

create or replace function public.admin_account_daily(p_from date, p_to date) returns table(
  id uuid, spent_on date, amount_paisa bigint, category text, note text, created_at timestamptz, bill_path text)
language plpgsql stable security definer set search_path to '' as $$
begin perform admin_core.require('finance.read');
  return query select d.id, d.spent_on, d.amount_paisa, c.name, d.note, d.created_at, d.bill_path from mainacct.daily_expenses d
  left join mainacct.categories c on c.id = d.category_id where d.deleted_at is null and d.spent_on between p_from and p_to
  order by d.spent_on desc, d.created_at desc limit 500; end $$;
create or replace function public.admin_account_daily_add(p_on date, p_amount bigint, p_category int, p_note text, p_bill_path text default null) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v uuid; begin perform admin_core.require('finance.export');
  if p_on > (now() at time zone 'Asia/Dhaka')::date then raise exception 'Future date not allowed' using errcode = '22023'; end if;
  insert into mainacct.daily_expenses(spent_on, amount_paisa, category_id, note, bill_path, created_by) values (p_on, p_amount, p_category, nullif(btrim(p_note), ''), p_bill_path, auth.uid()) returning id into v;
  perform admin_core.write_audit(auth.uid(), 'account.daily_add', 'account', v::text, p_note, null, jsonb_build_object('amount_paisa', p_amount, 'on', p_on), 'main-account'); return v; end $$;
create or replace function public.admin_account_daily_delete(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
begin perform admin_core.require('finance.export');
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Reason required' using errcode = '22023'; end if;
  update mainacct.daily_expenses set deleted_at = now(), deleted_reason = p_reason where id = p_id and deleted_at is null;
  perform admin_core.write_audit(auth.uid(), 'account.daily_delete', 'account', p_id::text, p_reason, null, null, 'main-account'); end $$;


-- Money in & out: every wallet movement in the period (ledger without platform records). Lines add up to the wallet change.
create or replace function public.admin_account_flow(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare a timestamptz := mainacct.dstart(p_from); b timestamptz := mainacct.dstart(p_to + 1); r jsonb; tot bigint; paid_out bigint;
begin
  perform admin_core.require('finance.read');
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1100 then raise exception 'Bad date range' using errcode = '22023'; end if;
  with l as (select kind, paisa, note, source from public.cash_ledger where kind <> 'platform' and created_at >= a and created_at < b),
  c as (select l.*, (l.kind = 'refund' and exists (select 1 from public.cash_requests q where q.id = l.source and q.kind = 'withdrawal')) wd_back from l)
  select jsonb_build_object(
    'deposits', coalesce(sum(paisa) filter (where kind = 'deposit'), 0),
    'guest_spending', coalesce(sum(paisa) filter (where kind = 'charge'), 0),
    'listener_pay_calls', coalesce(sum(paisa) filter (where kind = 'earning' and note = 'কল থেকে আয়'), 0),
    'listener_pay_sessions', coalesce(sum(paisa) filter (where kind = 'earning' and note = 'সেশন থেকে আয়'), 0),
    'listener_pay_booking', coalesce(sum(paisa) filter (where kind = 'earning' and (note = 'বুকিং সেশন থেকে আয়' or note like 'আগাম বুকিং আয়%')), 0),
    'listener_pay_other', coalesce(sum(paisa) filter (where kind = 'earning' and note is distinct from 'কল থেকে আয়' and note is distinct from 'সেশন থেকে আয়' and note is distinct from 'বুকিং সেশন থেকে আয়' and note not like 'আগাম বুকিং আয়%'), 0),
    'refunds', coalesce(sum(paisa) filter (where kind = 'refund' and not wd_back), 0),
    'withdrawals_requested', coalesce(sum(paisa) filter (where kind = 'withdrawal'), 0),
    'withdrawals_returned', coalesce(sum(paisa) filter (where wd_back), 0),
    'referral_bonus', coalesce(sum(paisa) filter (where kind = 'bonus' and note like 'রেফার বোনাস%'), 0),
    'rewards', coalesce(sum(paisa) filter (where kind = 'bonus' and note not like 'রেফার বোনাস%'), 0),
    'admin_added', coalesce(sum(paisa) filter (where kind = 'adjustment' and paisa > 0 and note not like 'বুকিং%'), 0),
    'admin_removed', coalesce(sum(paisa) filter (where kind = 'adjustment' and paisa < 0 and note not like 'বুকিং%'), 0),
    'booking_penalty_dues', coalesce(sum(paisa) filter (where kind = 'adjustment' and note like 'বুকিং%'), 0),
    'other', coalesce(sum(paisa) filter (where kind not in ('deposit','charge','earning','refund','withdrawal','bonus','adjustment')), 0)), coalesce(sum(paisa), 0)
  into r, tot from c;
  select coalesce(sum(paisa), 0) into paid_out from admin_core.withdrawal_requests where status = 'paid' and reviewed_at >= a and reviewed_at < b;
  return r || jsonb_build_object('wallet_change', tot, 'withdrawals_paid_info', paid_out, 'from', p_from, 'to', p_to);
end $$;

-- Income vs expenses, last 6 Dhaka months. One light query.
create or replace function public.admin_account_trend() returns table(month date, income bigint, expenses bigint)
language plpgsql stable security definer set search_path to '' as $$
declare m0 date := (date_trunc('month', now() at time zone 'Asia/Dhaka') - interval '5 months')::date;
begin
  perform admin_core.require('finance.read');
  return query
  select g.m::date,
    coalesce((select sum(l.paisa) from public.cash_ledger l where l.kind = 'platform' and l.created_at >= mainacct.dstart(g.m::date) and l.created_at < mainacct.dstart((g.m + interval '1 month')::date)), 0)::bigint,
    (coalesce((select sum(p.paid_paisa) from mainacct.monthly_payments p where p.paid_on >= g.m::date and p.paid_on < (g.m + interval '1 month')::date), 0)
     + coalesce((select sum(d.amount_paisa) from mainacct.daily_expenses d where d.deleted_at is null and d.spent_on >= g.m::date and d.spent_on < (g.m + interval '1 month')::date), 0))::bigint
  from generate_series(m0, m0 + interval '5 months', interval '1 month') g(m) order by 1;
end $$;

-- Bill photos: private bucket, only admins with finance permission (read: finance.read, write: finance.export). 5 MB, images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('account-bills', 'account-bills', false, 5242880, array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
drop policy if exists account_bills_read on storage.objects;
create policy account_bills_read on storage.objects for select to authenticated using (bucket_id = 'account-bills' and public.admin_can('finance.read'));
drop policy if exists account_bills_write on storage.objects;
create policy account_bills_write on storage.objects for insert to authenticated with check (bucket_id = 'account-bills' and public.admin_can('finance.export') and name ~ '^daily/[0-9a-f-]{36}\.(jpg|png|webp)$');

do $$ declare f text; begin
  foreach f in array array['admin_account_overview(date,date)','admin_account_check()','admin_account_categories()','admin_account_category_add(text)',
    'admin_account_monthly(date)','admin_account_monthly_save(uuid,text,int,bigint,int,boolean)','admin_account_monthly_pay(uuid,date,bigint,date,text)',
    'admin_account_monthly_unpay(uuid,date,text)','admin_account_daily(date,date)','admin_account_daily_add(date,bigint,int,text,text)','admin_account_daily_delete(uuid,text)','admin_account_flow(date,date)','admin_account_trend()']
  loop execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f); end loop; end $$;
commit;
