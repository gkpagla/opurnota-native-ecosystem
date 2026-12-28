-- 61: Admin Agora settings: list saved Agora accounts, switch the active one, name them.
-- Additive only. Does not touch call_agora_context, admin_agora_settings or old rows.
-- Never returns the certificate (not even encrypted). Rollback: 61_agora_saved_accounts_rollback.sql
begin;

create table if not exists support_private.agora_labels (
  app_id text primary key check (app_id ~ '^[a-f0-9]{32}$'),
  label text not null check (char_length(btrim(label)) between 1 and 40)
);
revoke all on support_private.agora_labels from public, anon, authenticated;

create or replace function public.admin_agora_accounts()
returns table(app_id text, label text, saved_at timestamptz, is_active boolean)
language plpgsql stable security definer set search_path to '' as $$
declare cur text;
begin
  perform admin_core.require('settings.manage');
  select c.app_id into cur from support_private.agora_configs c order by c.id desc limit 1;
  return query
    select s.app_id,
           coalesce(l.label, 'Agora ' || s.n),
           s.first_at,
           s.app_id is not distinct from cur
    from (
      select c.app_id, min(c.activated_at) first_at, row_number() over (order by min(c.id)) n
      from support_private.agora_configs c where c.app_id is not null group by c.app_id
    ) s
    left join support_private.agora_labels l on l.app_id = s.app_id
    order by s.first_at;
end;
$$;

create or replace function public.admin_agora_activate(p_app_id text)
returns boolean
language plpgsql security definer set search_path to '' as $$
declare actor uuid := admin_core.require('settings.manage'); src support_private.agora_configs%rowtype; cur text;
begin
  select c.app_id into cur from support_private.agora_configs c order by c.id desc limit 1;
  if cur is not distinct from p_app_id then return false; end if;
  select * into src from support_private.agora_configs c
    where c.app_id = p_app_id and c.encrypted_certificate is not null order by c.id desc limit 1;
  if not found then raise exception 'Saved account not found' using errcode = '22023'; end if;
  insert into support_private.agora_configs(app_id, encrypted_certificate, activated_by)
    values (src.app_id, src.encrypted_certificate, actor);
  perform admin_core.write_audit(actor, 'settings.agora_activate', 'agora', 'agora', 'Switch saved Agora account',
    jsonb_build_object('app_id', cur), jsonb_build_object('app_id', p_app_id), 'rpc');
  return true;
end;
$$;

create or replace function public.admin_agora_set_label(p_app_id text, p_label text)
returns void
language plpgsql security definer set search_path to '' as $$
declare actor uuid := admin_core.require('settings.manage');
begin
  if not exists (select 1 from support_private.agora_configs c where c.app_id = p_app_id) then
    raise exception 'Saved account not found' using errcode = '22023';
  end if;
  if nullif(btrim(p_label), '') is null then
    delete from support_private.agora_labels where app_id = p_app_id;
  else
    insert into support_private.agora_labels(app_id, label) values (p_app_id, btrim(p_label))
      on conflict (app_id) do update set label = excluded.label;
  end if;
  perform admin_core.write_audit(actor, 'settings.agora_label', 'agora', 'agora', 'Name Agora account',
    null, jsonb_build_object('app_id', p_app_id, 'label', btrim(p_label)), 'rpc');
end;
$$;

revoke all on function public.admin_agora_accounts(), public.admin_agora_activate(text), public.admin_agora_set_label(text, text) from public, anon;
grant execute on function public.admin_agora_accounts(), public.admin_agora_activate(text), public.admin_agora_set_label(text, text) to authenticated;
commit;
