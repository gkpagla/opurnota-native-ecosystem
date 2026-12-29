-- Rollback for 77_web_guests_admin.sql: back to the 76 behaviour (the stored details/reasons columns stay, harmless).
begin;
drop function if exists public.admin_web_guests(date, integer);
delete from admin_core.menu_map where fn = 'admin_web_guests';
update admin_core.staff_access set permissions = array_remove(permissions, 'm.webguests:view');
delete from admin_core.menu_catalog where id = 'webguests';
drop function if exists public.web_visitor_register_device(text, text, jsonb);
create or replace function public.web_visitor_register_device(p_browser text, p_fp text)
returns jsonb language sql security definer set search_path = '' as $$ select jsonb_build_object('free_blocked', false) $$;
revoke all on function public.web_visitor_register_device(text, text) from public, anon;
grant execute on function public.web_visitor_register_device(text, text) to authenticated;
commit;
-- NOTE: the rollback keeps the website working but turns the device check OFF. To get the 76 check back, run live-sql/76_web_visitor.sql again.
