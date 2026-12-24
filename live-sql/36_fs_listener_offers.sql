-- Full Friendly Session: selected Listeners see the active offers (name, minutes, what THEY get). Additive, read only.
-- Rollback: drop function public.fs_sessions_listener().
create or replace function public.fs_sessions_listener() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from support_private.fs_listeners where user_id = auth.uid())
    then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'seconds', s.seconds, 'listener_paisa', s.listener_paisa)
      order by s.guest_paisa desc, s.seconds desc) from support_private.fs_sessions s where s.active), '[]'::jsonb)
    else '[]'::jsonb end;
$$;
revoke all on function public.fs_sessions_listener() from public, anon;
grant execute on function public.fs_sessions_listener() to authenticated;
