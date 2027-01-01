-- 116 Pending page hint 'money came elsewhere': only for money not already tied to an approved request and that arrived within 2 hours before this request.
create or replace function public.admin_pay_auto_pending() returns jsonb
language plpgsql security definer set search_path='' as $$
declare show_phone boolean:=true; auto_on boolean; lim bigint; nlim bigint; apr boolean; out jsonb:='[]'; r record; s pay_auto.sms%rowtype; n pay_auto.notifs%rowtype;
        reason text; arrived text; detail text; c int;
begin
  perform admin_core.require('payouts.read');
  begin perform admin_core.require('users.read'); exception when others then show_phone:=false; end;
  auto_on:=coalesce((pay_auto.setting('auto_enabled'))::text::boolean,false); apr:=coalesce((pay_auto.setting('approval_on'))::text::boolean,false);
  lim:=(pay_auto.setting('approval_limit_paisa'))::text::bigint; nlim:=(pay_auto.setting('notif_limit_paisa'))::text::bigint;
  for r in select q.*,p.nickname,p.phone from public.cash_requests q left join public.profiles p on p.id=q.user_id
           where q.kind='deposit' and q.status='pending' and q.created_at>now()-interval '7 days' order by q.created_at desc limit 100 loop
    reason:=null; arrived:='no'; detail:=null;
    if r.auto_state='sibling_credited' then reason:='sibling'; arrived:='maybe'; detail:='একই ইউজারের একই অঙ্কের আরেকটা রিকোয়েস্টে টাকা যোগ হয়ে গেছে';
    elsif r.trx_id is null then reason:='no_id';
    elsif r.trx_id ~ '^(880)?1?[0-9]{10,11}$' and r.trx_id ~ '^[0-9]+$' and (pay_auto.num(r.trx_id) ~ '^01[0-9]{9}$') then reason:='phone_id';
    else
      select * into s from pay_auto.sms x where x.method=r.trx_method and x.trx_id=r.trx_id;
      if found then
        arrived:='yes';
        reason:=case coalesce(s.note,'') when 'over limit' then 'over_limit' when 'balance mismatch' then 'balance_mismatch' when 'time mismatch' then 'time_mismatch'
           when 'amount mismatch' then 'amount_mismatch' when 'before phone start' then 'before_phone' when 'possible already added' then 'possible_added'
           when 'sender number differs' then 'sender_differs' when 'number not given' then 'no_number' when 'sms has no number' then 'sms_no_number' when 'auto off' then 'auto_off' when 'already credited via notification' then 'notif_other' else 'sms_held' end;
        if s.status='unmatched' then reason:='sms_held'; end if;
        detail:='SMS এসেছে: '||(s.paisa/100)||' টাকা';
      else
        -- no SMS with this ID: did a notification with this number+amount arrive?
        select * into n from pay_auto.notifs y where y.method='nagad' and r.trx_method='nagad' and y.from_number=r.from_number and y.paisa=r.paisa
           and y.status in('new','review','suspect') and y.notif_time>r.created_at-interval '6 hours' order by y.notif_time desc limit 1;
        if found then
          arrived:='yes';
          select count(*) into c from public.cash_requests q where q.kind='deposit' and q.status='pending' and q.id<>r.id and q.trx_method=r.trx_method and q.from_number=r.from_number and q.paisa=r.paisa;
          reason:=case when n.notif_time not between coalesce(r.trx_at,r.created_at)-interval '10 minutes' and coalesce(r.trx_at,r.created_at)+interval '10 minutes' then 'late_notif'
                  when n.note='before phone start' then 'before_phone' when n.note='possible already added' then 'possible_added'
                  when c>0 then 'two_same' when not auto_on then 'auto_off' when n.paisa>nlim then 'over_notif_limit' when apr and n.paisa>lim then 'over_limit' else 'notif_waiting' end;
          detail:='টাকা এসেছে '||to_char(n.notif_time at time zone 'Asia/Dhaka','HH12:MI AM, DD/MM')||' ('||(n.paisa/100)||' টাকা, নগদ নোটিফিকেশন)';
        else
          -- same amount arrived under another method or number? (possibility only)
          select 'nagad '||coalesce(y.from_number,''),y.paisa into detail,c from pay_auto.notifs y where y.paisa=r.paisa and y.status in('new','review','suspect') and y.request_id is null
             and (r.trx_method<>'nagad' or y.from_number is distinct from r.from_number) and y.notif_time>r.created_at-interval '2 hours' order by y.notif_time desc limit 1;
          if found then arrived:='maybe'; reason:='maybe_other'; detail:='একই অঙ্কের টাকা ('||(c/100)||') '||detail||' থেকে এসেছে';
          else
            select 'SMS '||x.method||' '||x.trx_id into detail from pay_auto.sms x where x.paisa=r.paisa and x.status in('unmatched','suspect') and x.sms_time>r.created_at-interval '2 hours'
              and not exists (select 1 from public.cash_requests z where z.status in('approved','paid') and z.trx_method=x.method and z.trx_id=x.trx_id)
              and (x.method is distinct from r.trx_method or x.trx_id is distinct from r.trx_id) order by x.sms_time desc limit 1;
            if found then arrived:='maybe'; reason:='maybe_other'; detail:='একই অঙ্কের টাকা এসেছে ('||detail||')';
            else reason:=case when not auto_on then 'auto_off' else 'nothing' end; end if;
          end if;
        end if;
      end if;
    end if;
    out:=out||jsonb_build_object('request_id',r.id,'name',coalesce(r.nickname,''),'phone',case when show_phone then r.phone end,'paisa',r.paisa,
      'method',r.trx_method,'trx',r.trx_id,'from_number',r.from_number,'created',r.created_at,'trx_at',r.trx_at,'reason',reason,'arrived',arrived,'detail',detail);
  end loop;
  return out;
end $$;
revoke all on function public.admin_pay_auto_pending() from public,anon;
grant execute on function public.admin_pay_auto_pending() to authenticated;
