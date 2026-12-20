create table support_private.app_popups (
  audience text primary key check (audience in ('a','b')),
  enabled boolean not null,
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 1000),
  revision uuid not null default gen_random_uuid()
);
alter table support_private.app_popups enable row level security;
revoke all on support_private.app_popups from public, anon, authenticated;

create function public.admin_app_popups()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('notices.manage');
  return coalesce((select jsonb_agg(to_jsonb(p)-'revision') from support_private.app_popups p),'[]'::jsonb);
end;
$$;

create function public.admin_save_app_popup(p_audience text,p_enabled boolean,p_title text,p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform admin_core.require('notices.manage');
  insert into support_private.app_popups as p(audience,enabled,title,body)
  values (p_audience,p_enabled,btrim(p_title),btrim(p_body))
  on conflict (audience) do update
    set enabled=excluded.enabled,title=excluded.title,body=excluded.body,revision=excluded.revision
    where (p.enabled,p.title,p.body) is distinct from (excluded.enabled,excluded.title,excluded.body);
end;
$$;

create function public.listener_app_popup()
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(p)-'audience'
  from support_private.app_popups p
  where p.audience='b' and p.enabled
    and exists(select 1 from public.profiles where id=auth.uid() and role='b');
$$;

create or replace function public.guest_active_free_offer()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id',o.id,'mode',o.mode,'ends_at',o.ends_at,'server_now',now(),
    'daily_minutes_limit',o.daily_minutes_limit,
    'popup',(select to_jsonb(p)-'audience' from support_private.app_popups p where p.audience='a')
  )
  from support_private.guest_free_offers o
  where exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='a')
    and o.stopped_at is null and o.starts_at<=now() and o.ends_at>now()
  order by o.starts_at desc limit 1;
$$;

revoke all on function public.admin_app_popups(),public.admin_save_app_popup(text,boolean,text,text),
  public.listener_app_popup() from public, anon;
grant execute on function public.admin_app_popups(),public.admin_save_app_popup(text,boolean,text,text),
  public.listener_app_popup() to authenticated;
