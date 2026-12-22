-- Support Telegram link on/off, editable from admin (additive, default OFF) + combined read. 2026-12-22
create table if not exists admin_core.support_telegram (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  url text not null default '',
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into admin_core.support_telegram(id) values (true) on conflict do nothing;
alter table admin_core.support_telegram enable row level security;

create or replace function public.support_links_get() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'whatsapp', (select case when enabled and number <> '' then jsonb_build_object('enabled', true, 'number', number)
                             else jsonb_build_object('enabled', false, 'number', '') end from admin_core.support_whatsapp where id),
    'telegram', (select case when enabled and url <> '' then jsonb_build_object('enabled', true, 'url', url)
                             else jsonb_build_object('enabled', false, 'url', '') end from admin_core.support_telegram where id));
$$;

create or replace function public.admin_support_telegram_get() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare r admin_core.support_telegram;
begin
  perform admin_core.require('settings.manage');
  select * into r from admin_core.support_telegram where id;
  return jsonb_build_object('enabled', r.enabled, 'url', r.url);
end;
$$;

create or replace function public.admin_set_support_telegram(p_enabled boolean, p_url text, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  old_v jsonb;
  u text := btrim(coalesce(p_url, ''));
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  if u ~ '^@[A-Za-z0-9_]{4,32}$' then u := 'https://t.me/' || substr(u, 2); end if;
  if u <> '' and u !~ '^https://t\.me/[A-Za-z0-9_+/-]{3,100}$' then
    raise exception 'Invalid Telegram link' using errcode = '22023';
  end if;
  if p_enabled and u = '' then
    raise exception 'Invalid Telegram link' using errcode = '22023';
  end if;
  select jsonb_build_object('enabled', enabled, 'url', url) into old_v from admin_core.support_telegram where id for update;
  update admin_core.support_telegram set enabled = p_enabled, url = u, updated_by = actor, updated_at = now() where id;
  perform admin_core.write_audit(actor, 'support_telegram.set', 'app_setting', 'support_telegram', p_reason, old_v,
    jsonb_build_object('enabled', p_enabled, 'url', u), 'rpc');
end;
$$;

revoke all on function public.support_links_get(), public.admin_support_telegram_get(), public.admin_set_support_telegram(boolean, text, text) from public, anon;
grant execute on function public.support_links_get() to anon, authenticated;
grant execute on function public.admin_support_telegram_get(), public.admin_set_support_telegram(boolean, text, text) to authenticated;
