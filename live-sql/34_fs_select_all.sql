-- Full Friendly Session: select / unselect ALL Listeners in one click (admin). Later Listeners are NOT added automatically.
-- Additive only. Rollback: drop function public.admin_fs_set_all(boolean, text).
create or replace function public.admin_fs_set_all(p_on boolean, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('rates.manage'); n int;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if p_on then
    insert into support_private.fs_listeners(user_id)
      select id from public.profiles where role = 'b' and phone not like 'deleted:%' on conflict do nothing;
    get diagnostics n = row_count;
  else
    delete from support_private.fs_listeners where true; get diagnostics n = row_count;
  end if;
  perform admin_core.write_audit(actor, 'fs_listener.set_all', 'fs_listeners', 'all', p_reason, null,
    jsonb_build_object('selected', p_on, 'changed', n), 'rpc');
  return n;
end $$;
revoke all on function public.admin_fs_set_all(boolean, text) from public, anon;
grant execute on function public.admin_fs_set_all(boolean, text) to authenticated;
