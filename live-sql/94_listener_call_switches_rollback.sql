-- Rollback of 94: switches become inert (functions keep working because lcb_off stays), then drop everything only if you also restore the old function bodies from live-sql/ history.
begin;
update support_private.listener_call_blocks set no_random = false, no_direct = false;
commit;
