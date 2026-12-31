-- Rollback for 73_menu_access.sql. Safe to run twice.
-- Puts the old checks back, removes the per-menu tokens from every admin, drops the new helpers and tables.
-- (Old-style permissions stay on each admin, so after rollback every admin can do what the old permissions allow.)

begin;

alter policy group_announcements_publish on public.group_announcements
  with check (( select admin_can('notices.manage'::text) ));
alter policy profiles_update_admin on public.profiles
  using (admin_can('users.manage'::text)) with check (admin_can('users.manage'::text));
alter policy topup_messages_insert_parties on public.topup_messages
  with check ((auth.uid() = sender_id) and exists (
    select 1 from public.topup_requests t
    where t.id = topup_messages.topup_id and t.status = 'pending'
      and (t.user_id = auth.uid() or admin_can('payouts.manage'::text))));

-- Undo the admin_can() patches (new text back to the old text).
do $do$
declare r record; d text;
begin
  for r in select * from (values
    ('public.send_support_message(uuid,text,text)', 'NOT public.admin_can(''support.manage'')',
       'NOT (public.admin_can(''support.manage'') AND public.admin_menu_edit(''support''))'),
    ('public.send_support_photo(uuid,text)', 'not public.admin_can(''support.manage'')',
       'not (public.admin_can(''support.manage'') and public.admin_menu_edit(''support''))'),
    ('public.process_due_bookings(integer)', 'admin_can(''bookings.manage'')',
       '(admin_can(''bookings.manage'') AND public.admin_menu_edit(''bookings''))'),
    ('public.recover_booking_dues(integer)', 'admin_can(''bookings.manage'')',
       '(admin_can(''bookings.manage'') AND public.admin_menu_edit(''bookings''))'),
    ('public.set_booking_slot_enabled(uuid,boolean)', 'ELSIF admin_can(''bookings.manage'')',
       'ELSIF (admin_can(''bookings.manage'') AND public.admin_menu_edit(''bookings''))')
  ) as t(fn, old_s, new_s) loop
    if to_regprocedure(r.fn) is null then continue; end if;
    d := pg_get_functiondef(r.fn::regprocedure);
    if position(r.new_s in d) > 0 then execute replace(d, r.new_s, r.old_s); end if;
  end loop;
end
$do$;
alter policy admin_read_reports on public.reports using (( select admin_can('users.read'::text) ));
alter policy call_ratings_admin_read on public.call_ratings using (( select admin_can('users.read'::text) ));
do $do$
begin
  execute $p$alter policy account_bills_write on storage.objects with check (
    (bucket_id = 'account-bills'::text) and admin_can('finance.export'::text) and (name ~ '^daily/[0-9a-f-]{36}\.(jpg|png|webp)$'::text))$p$;
  execute $p$alter policy support_photos_insert on storage.objects with check (
    (bucket_id = 'support-photos'::text) and ((((storage.foldername(name))[1] = (( select auth.uid() as uid))::text)
      and ( select support_photo_upload_ok(( select auth.uid() as uid)) as support_photo_upload_ok))
      or ( select admin_can('support.manage'::text) as admin_can)))$p$;
exception when others then
  raise notice 'Storage policies not changed: %', sqlerrm;
end
$do$;

create or replace function admin_core.require(p_permission text)
returns uuid language plpgsql stable security definer set search_path = '' as $fn$
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if not (p_permission = any(public.admin_permissions())) then
    raise exception 'Permission % required', p_permission using errcode = '42501';
  end if;
  return auth.uid();
end;
$fn$;

create or replace function public.admin_story_enabled(p_enabled boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_enabled is not null then
    update chat.story_settings set enabled=p_enabled where id;
    perform admin_core.write_audit(actor,'story.enabled','story','settings','Group chat on/off',
      '{}'::jsonb,jsonb_build_object('enabled',p_enabled),'rpc');
  end if;
  return (select enabled from chat.story_settings);
end;
$fn$;

create or replace function public.admin_story_guest_enabled(p_enabled boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_enabled is not null then
    update chat.story_settings set guest_enabled=p_enabled where id;
    perform admin_core.write_audit(actor,'story.guest_enabled','story','settings','Guest group chat on/off',
      '{}'::jsonb,jsonb_build_object('guest_enabled',p_enabled),'rpc');
  end if;
  return (select guest_enabled from chat.story_settings);
end;
$fn$;

create or replace function public.admin_story_limit(p_limit integer default null)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_limit is not null then
    update chat.story_settings set daily_limit=p_limit where id;
    perform admin_core.write_audit(actor,'story.limit','story','settings','Daily free messages',
      '{}'::jsonb,jsonb_build_object('limit',p_limit),'rpc');
  end if;
  return (select daily_limit from chat.story_settings);
end;
$fn$;

create or replace function public.admin_recording_retention(p_hours integer default null)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_hours is not null then
    if p_hours < 1 then raise exception 'Enter a positive number of hours'; end if;
    update call_rec.settings set retention_hours = p_hours, updated_at = now(), updated_by = actor where id;
  end if;
  return (select retention_hours from call_rec.settings where id);
end;
$fn$;

create or replace function public.admin_screen_share_enabled(p_enabled boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $fn$
declare actor uuid; cur boolean;
begin
  if p_enabled is null then
    begin
      actor := admin_core.require('support.manage');
    exception when others then
      actor := admin_core.require('settings.manage');
    end;
  else
    actor := admin_core.require('settings.manage');
  end if;
  select enabled into cur from growth.feature_flags where key = 'support.screen_share';
  if cur is null then raise exception 'unknown_flag' using errcode = '22023'; end if;
  if p_enabled is not null and p_enabled is distinct from cur then
    update growth.feature_flags set enabled = p_enabled, updated_by = actor, updated_at = now() where key = 'support.screen_share';
    perform admin_core.write_audit(actor, 'screen_share.switch', 'setting', 'support.screen_share', 'Screen share on/off',
      jsonb_build_object('enabled', cur), jsonb_build_object('enabled', p_enabled), 'rpc');
    cur := p_enabled;
  end if;
  return cur;
end $fn$;

create or replace function public.admin_set_staff_access(p_user uuid, p_permissions text[], p_reason text)
returns void language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('staff.manage'); old_p text[];
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023'; end if;
  if p_user = actor then raise exception 'You cannot change your own access' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'admin') then
    raise exception 'Admin account not found' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_permissions) x
             where x <> all (admin_core.role_permissions('owner')) or x = 'staff.manage') then
    raise exception 'Unknown permission' using errcode = '22023'; end if;
  select permissions into old_p from admin_core.staff_access where user_id = p_user for update;
  insert into admin_core.staff_roles(user_id, roles, updated_by) values (p_user, array['viewer'], actor)
    on conflict (user_id) do update set roles = array['viewer'], updated_by = actor, updated_at = now();
  insert into admin_core.staff_access(user_id, permissions, updated_by) values (p_user, p_permissions, actor)
    on conflict (user_id) do update set permissions = excluded.permissions, updated_by = actor, updated_at = now();
  if not ('support.manage' = any(p_permissions)) then
    delete from support_private.admin_push_subscriptions where admin_id = p_user;
  end if;
  perform admin_core.write_audit(actor, 'staff.access_set', 'admin', p_user::text, p_reason,
    to_jsonb(old_p), to_jsonb(p_permissions), 'rpc');
end $fn$;

-- Remove the per-menu tokens (old-style permissions stay).
update admin_core.staff_access a
set permissions = array(select x from unnest(a.permissions) x where x not like 'm.%')
where exists (select 1 from unnest(a.permissions) p where p like 'm.%');

drop function if exists public.admin_menu_edit(text);
drop function if exists public.admin_menu_view(text);
drop function if exists admin_core.require_edit(text, text);
drop function if exists admin_core.menu_allows(text, text[], text);
drop function if exists admin_core.menu_allows(text, text[]);
drop function if exists admin_core.caller_fn(text);
drop table if exists admin_core.menu_map;
drop table if exists admin_core.menu_catalog;

commit;
