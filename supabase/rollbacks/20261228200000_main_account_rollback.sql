-- Rollback of 67_main_account.sql. Deletes ONLY the Main Account expense data and functions; ledger/wallets untouched.
begin;
drop function if exists public.admin_account_overview(date,date), public.admin_account_check(), public.admin_account_categories(), public.admin_account_category_add(text),
  public.admin_account_monthly(date), public.admin_account_monthly_save(uuid,text,int,bigint,int,boolean), public.admin_account_monthly_pay(uuid,date,bigint,date,text),
  public.admin_account_monthly_unpay(uuid,date,text), public.admin_account_daily(date,date), public.admin_account_daily_add(date,bigint,int,text), public.admin_account_daily_delete(uuid,text);
drop schema if exists mainacct cascade;
commit;
