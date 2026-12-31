drop trigger if exists pay_auto_manual_deposit on public.cash_requests;
drop function if exists pay_auto.on_manual_deposit();
-- then re-run 102 (create or replace) to restore try_match.
