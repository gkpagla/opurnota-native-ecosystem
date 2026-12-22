-- Support WhatsApp on/off + number, editable from admin (additive, default OFF). 2026-12-22
create table if not exists admin_core.support_whatsapp (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  number text not null default '',
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into admin_core.support_whatsapp(id) values (true) on conflict do nothing;
alter table admin_core.support_whatsapp enable row level security;

create or replace function public.support_whatsapp_get() returns jsonb
language sql stable security definer set search_path to '' as $$
  select case when enabled and number <> '' then jsonb_build_object('enabled', true, 'number', number)
         else jsonb_build_object('enabled', false, 'number', '') end
  from admin_core.support_whatsapp where id;
$$;

create or replace function public.admin_support_whatsapp_get() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare r admin_core.support_whatsapp;
begin
  perform admin_core.require('settings.manage');
  select * into r from admin_core.support_whatsapp where id;
  return jsonb_build_object('enabled', r.enabled, 'number', r.number);
end;
$$;

create or replace function public.admin_set_support_whatsapp(p_enabled boolean, p_number text, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  old_v jsonb;
  n text := regexp_replace(coalesce(p_number, ''), '[^0-9]', '', 'g');
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  if p_enabled and char_length(n) not between 8 and 15 then
    raise exception 'Invalid number' using errcode = '22023';
  end if;
  if not p_enabled and char_length(n) > 15 then
    raise exception 'Invalid number' using errcode = '22023';
  end if;
  select jsonb_build_object('enabled', enabled, 'number', number) into old_v from admin_core.support_whatsapp where id for update;
  update admin_core.support_whatsapp set enabled = p_enabled, number = n, updated_by = actor, updated_at = now() where id;
  perform admin_core.write_audit(actor, 'support_whatsapp.set', 'app_setting', 'support_whatsapp', p_reason, old_v,
    jsonb_build_object('enabled', p_enabled, 'number', n), 'rpc');
end;
$$;

revoke all on function public.support_whatsapp_get(), public.admin_support_whatsapp_get(), public.admin_set_support_whatsapp(boolean, text, text) from public, anon;
grant execute on function public.support_whatsapp_get() to anon, authenticated;
grant execute on function public.admin_support_whatsapp_get(), public.admin_set_support_whatsapp(boolean, text, text) to authenticated;
