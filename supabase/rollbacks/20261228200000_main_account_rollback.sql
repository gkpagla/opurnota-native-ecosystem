-- Rollback of 67_main_account.sql. Deletes ONLY the Main Account expense data and functions; ledger/wallets untouched.
begin;
drop function if exists public.admin_account_adjustment_tag(bigint,text), public.admin_account_tag_credit(uuid,text), public.admin_account_adjustments(int,bigint), public.admin_account_adjustments_summary(date,date), public.admin_account_test_spend(date,date), public.admin_account_overview(date,date), public.admin_account_check(), public.admin_account_categories(), public.admin_account_category_add(text),
  public.admin_account_monthly(date), public.admin_account_monthly_save(uuid,text,int,bigint,int,boolean), public.admin_account_monthly_pay(uuid,date,bigint,date,text),
  public.admin_account_monthly_unpay(uuid,date,text), public.admin_account_daily(date,date), public.admin_account_daily_add(date,bigint,int,text,text), public.admin_account_flow(date,date), public.admin_account_trend(), public.admin_account_daily_delete(uuid,text);
drop policy if exists account_bills_read on storage.objects; drop policy if exists account_bills_write on storage.objects;
-- Bill photos already uploaded stay in storage bucket account-bills (delete them in the Storage page if wanted; Supabase blocks deleting a non-empty bucket by SQL).
drop schema if exists mainacct cascade;
commit;
