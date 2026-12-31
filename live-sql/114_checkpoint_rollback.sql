-- Rollback of 114: removes Check Point. Sessions/billing functions were never changed.
begin;
drop trigger if exists a0_checkpoint_suspend on auth.users;
drop function if exists support_private.checkpoint_suspend_trg();
-- account_guard_precheck: re-run the live definition (account_guard.sql) to remove the one added check; harmless if left (the table is dropped below, the check is wrapped).
drop trigger if exists checkpoint_free_before_insert on public.daily_free_usage;
drop function if exists support_private.checkpoint_free_trg();
delete from admin_core.menu_map where fn like 'admin_checkpoint_%';
drop function if exists public.admin_checkpoint_suspend(text, boolean, timestamptz, text);
drop function if exists public.admin_checkpoint_list(text, integer), public.admin_checkpoint_free(text, uuid[], boolean, text),
  public.admin_checkpoint_block(text, uuid, boolean, text), public.admin_checkpoint_ok(text, boolean, text), public.admin_checkpoint_note(text, text);
drop table if exists support_private.checkpoint_suspended, support_private.checkpoint_events, support_private.checkpoint_ok, support_private.checkpoint_free_off;
commit;
