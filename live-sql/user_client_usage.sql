create table support_private.client_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  client text not null check (client in ('web', 'app')),
  platform text not null check ((client = 'web' and platform = 'web') or (client = 'app' and platform in ('android', 'ios'))),
  app_version text,
  last_used_at timestamptz not null,
  primary key (user_id, client)
);
alter table support_private.client_usage enable row level security;
revoke all on support_private.client_usage from public, anon, authenticated;

create function public.record_client_usage(p_platform text, p_app_version text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  client_kind text;
  version_text text;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_platform is null or p_platform not in ('web', 'android', 'ios') then
    raise exception 'Invalid platform' using errcode = '22023';
  end if;
  client_kind := case when p_platform = 'web' then 'web' else 'app' end;
  if client_kind = 'app' and char_length(p_app_version) <= 32 and p_app_version ~ '^[0-9][a-zA-Z0-9.+-]*$' then
    version_text := p_app_version;
  end if;
  insert into support_private.client_usage as u (user_id, client, platform, app_version, last_used_at)
  values (actor, client_kind, p_platform, version_text, statement_timestamp())
  on conflict (user_id, client) do update
  set platform = excluded.platform, app_version = excluded.app_version, last_used_at = excluded.last_used_at
  where excluded.last_used_at >= u.last_used_at
    and (u.platform is distinct from excluded.platform or u.app_version is distinct from excluded.app_version
      or excluded.last_used_at - u.last_used_at >= interval '1 minute');
end;
$$;
revoke all on function public.record_client_usage(text,text) from public, anon;
grant execute on function public.record_client_usage(text,text) to authenticated;

create function public.admin_user_client_usage(p_user uuid)
returns table (client text, platform text, app_version text, last_used_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('users.read');
  return query
    select u.client, u.platform, u.app_version, u.last_used_at
    from support_private.client_usage u where u.user_id = p_user
    order by u.client;
end;
$$;
revoke all on function public.admin_user_client_usage(uuid) from public, anon;
grant execute on function public.admin_user_client_usage(uuid) to authenticated;
