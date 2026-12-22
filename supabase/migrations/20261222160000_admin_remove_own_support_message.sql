create function public.admin_remove_own_support_message(p_user uuid, p_message uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := admin_core.require('users.manage');
begin
  update public.support_messages
  set body = '[বার্তা সরানো হয়েছে]',
      expires_at = least(expires_at, clock_timestamp())
  where id = p_message
    and user_id = p_user
    and sender_id = actor
    and sender_id <> user_id
    and kind = 'message'
    and source_key is null;
  return found;
end;
$$;

revoke all on function public.admin_remove_own_support_message(uuid, uuid) from public, anon;
grant execute on function public.admin_remove_own_support_message(uuid, uuid) to authenticated;
