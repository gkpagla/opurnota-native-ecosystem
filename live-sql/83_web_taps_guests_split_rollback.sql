-- Rollback of 83: the admin functions go back to their previous versions, the tap functions are removed.
-- The table webvisitor.taps is kept (holds the taps already collected); drop it by hand if it is not wanted.
begin;
drop function if exists public.web_visitor_tap(text, text, text, jsonb);
drop function if exists public.web_visitor_tap_done(uuid, text, integer, jsonb);
update admin_core.menu_catalog set label = 'Web guests' where id = 'webguests';
create or replace function public.admin_list_users(p_search text default ''::text, p_group text default ''::text, p_offset integer default 0)
 returns table(id uuid, nickname text, role text, is_verified boolean, created_at timestamp with time zone, balance integer, total_earned integer, total_spent integer, matching_count bigint)
 language plpgsql stable security definer set search_path to '' as $function$
declare
  search_term text := lower(left(btrim(coalesce(p_search, '')), 100));
  login_mobile text := case
    when search_term ~ '^[+]?(88)?01[3-9][0-9]{8}$' then right(search_term, 11)
    when search_term ~ '^1[3-9][0-9]{8}$' then '0' || search_term
  end;
begin
  perform admin_core.require('users.read');
  if not public.is_admin() then raise exception 'Admin access required' using errcode = '42501'; end if;
  return query
    select p.id, p.nickname, p.role, p.is_verified, p.created_at,
           w.balance, w.total_earned, w.total_spent, count(*) over ()
    from public.profiles p
    left join public.wallets w on w.user_id = p.id
    where (coalesce(p_group, '') = '' or p.role = p_group)
      and (search_term = '' or strpos(lower(p.nickname), search_term) > 0 or strpos(p.id::text, search_term) > 0
        or (login_mobile is not null and exists (
          select 1 from auth.users u
          where u.id = p.id
            and (u.phone in (login_mobile, '88' || login_mobile, '+88' || login_mobile, right(login_mobile, 10))
              or split_part(u.email, '@', 1) in (login_mobile, '88' || login_mobile, '+88' || login_mobile, right(login_mobile, 10)))
        )))
    order by p.created_at desc, p.id desc
    limit 25 offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;
-- admin_web_guests: re-run live-sql/80_web_tap_fail.sql (it holds the previous definition).
commit;
