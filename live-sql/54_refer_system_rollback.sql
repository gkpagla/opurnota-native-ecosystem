-- Rollback of 54_refer_system.sql. Bonuses already paid stay in wallets (cash_ledger kind 'bonus'). The refer.* tables are kept
-- (history) unless you uncomment the last line.
drop trigger if exists refer_on_platform_income on public.cash_ledger;
drop function if exists public.refer_preview(text), public.refer_claim(text, text), public.refer_my(), public.refer_history(integer),
  public.refer_withdraw(uuid, bigint, text, text), public.admin_refer_overview(), public.admin_refer_links(text, integer),
  public.admin_refer_bonuses(integer), public.admin_refer_settings(boolean, integer, text), public.admin_refer_set(uuid, text, text),
  public.admin_refer_reverse(uuid, text);
drop function if exists refer.on_platform_income();
-- drop schema refer cascade;
