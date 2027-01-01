CREATE OR REPLACE FUNCTION public.admin_user_profile(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform admin_core.require('users.read');
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'id', p.id, 'nickname', p.nickname, 'role', p.role, 'is_verified', p.is_verified,
      'avatar_url', p.avatar_url, 'language', p.language, 'registered_at', u.created_at,
      'age_years', (
        select case
          when g.birth_date <= (now() at time zone 'Asia/Dhaka')::date
          then extract(year from age((now() at time zone 'Asia/Dhaka')::date, g.birth_date))::integer
        end
        from account_guard.age_attestations g
        where g.user_id = p.id and g.birth_date is not null
        order by g.created_at desc nulls last, g.birth_date desc limit 1
      ),
      'phone', coalesce(nullif(p.phone, ''), nullif(u.phone, '')),
      'email', u.email,
      'balance', coalesce(w.balance_paisa, 0), 'total_earned', coalesce(t.earned, 0),
      'total_spent', coalesce(t.spent, 0),
      'status', case when c.temporary then 'suspended' when c.user_id is not null then 'closed'
        when u.banned_until > now() then 'restricted' else 'active' end,
      'suspension', (select jsonb_build_object('suspended', e.suspended, 'reason', e.reason,
        'at', e.created_at, 'actor_id', e.actor_id)
        from support_private.account_suspension_events e
        where e.user_id = p.id order by e.id desc limit 1))
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.cash_wallets w on w.user_id = p.id
    left join support_private.closed_accounts c on c.user_id = p.id
    left join lateral (
      select sum(l.paisa) filter (where l.kind in ('earning', 'bonus')) as earned,
             -sum(l.paisa) filter (where l.kind = 'charge') as spent
      from public.cash_ledger l where l.user_id = p.id
    ) t on true
    where p.id = p_user
  );
end;
$function$;
