-- Additive, sandbox first. No legacy billing function or referral reward is modified.
begin;
create schema referral_tree;
revoke all on schema referral_tree from public, anon, authenticated;
create table referral_tree.settings (
 id boolean primary key default true check(id), enabled boolean not null default false,
 indirect_enabled boolean not null default false,
 direct_bps integer not null default 500 check(direct_bps between 0 and 500),
 indirect_bps integer not null default 100 check(indirect_bps between 0 and 100),
 expense_per_minute_paisa integer not null default 0 check(expense_per_minute_paisa >= 0),
 budget_paisa bigint check(budget_paisa >= 0)
);
insert into referral_tree.settings(id) values(true);
create table referral_tree.codes (
 user_id uuid primary key references public.profiles(id), code text not null unique
);
create table referral_tree.edges (
 child_id uuid primary key references public.profiles(id), parent_id uuid not null references public.profiles(id),
 claimed_at timestamptz not null default now(),
 check(child_id <> parent_id)
);
create index referral_tree_parent on referral_tree.edges(parent_id);
create table referral_tree.ledger (
 id uuid primary key default gen_random_uuid(), dispatch_id uuid not null, session_kind text not null default 'dispatch' check(session_kind in ('dispatch','booking')),
 beneficiary_id uuid not null references public.profiles(id), referred_id uuid not null references public.profiles(id),
 level integer not null check(level in (1,2)), base_paisa bigint not null check(base_paisa>0),
 rate_bps integer not null check(rate_bps between 0 and 500), amount_paisa bigint not null check(amount_paisa>0),
 status text not null default 'held' check(status in ('held','released','reversed')),
 expense_paisa bigint not null, net_snapshot bigint not null,
 created_at timestamptz not null default now(), released_at timestamptz,
 unique(session_kind,dispatch_id,beneficiary_id,referred_id,level)
);
create index referral_tree_ledger_user on referral_tree.ledger(beneficiary_id,created_at desc);
create table referral_tree.processed (dispatch_id uuid not null, session_kind text not null default 'dispatch', evaluated_at timestamptz not null default now(), primary key(session_kind,dispatch_id));
create table referral_tree.audit (
 id bigint generated always as identity primary key, actor uuid, action text not null,
 reason text not null, details jsonb not null, created_at timestamptz not null default now()
);
alter table referral_tree.settings enable row level security;
alter table referral_tree.codes enable row level security;
alter table referral_tree.edges enable row level security;
alter table referral_tree.ledger enable row level security;
alter table referral_tree.audit enable row level security;
alter table referral_tree.processed enable row level security;
revoke all on all tables in schema referral_tree from public,anon,authenticated;

create function referral_tree.actor() returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
 if uid is null or not exists(select 1 from public.profiles where id=uid and role in ('a','b'))
 or support_private.is_blocked(uid) then raise exception 'not_allowed' using errcode='42501'; end if;
 return uid;
end $$;

create function public.referral_tree_claim(p_code text) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid := referral_tree.actor(); parent uuid; s referral_tree.settings;
begin
 perform pg_advisory_xact_lock(1912601);
 select * into s from referral_tree.settings;
 if not s.enabled then raise exception 'referral_disabled'; end if;
 select user_id into parent from referral_tree.codes where code=upper(btrim(p_code));
 if parent is null or parent=uid or support_private.is_blocked(parent) then raise exception 'invalid_code'; end if;
 if exists(select 1 from referral_tree.edges where child_id=uid and parent_id=parent) then return; end if;
 if exists(select 1 from referral_tree.edges where child_id=uid) then raise exception 'already_referred'; end if;
 if not exists(select 1 from public.profiles where id=uid and created_at>now()-interval '30 days') then raise exception 'claim_window_over'; end if;
 if exists(with recursive ancestors as (
   select parent_id from referral_tree.edges where child_id=parent
   union select e.parent_id from referral_tree.edges e join ancestors a on e.child_id=a.parent_id
 ) select 1 from ancestors where parent_id=uid) then raise exception 'referral_cycle'; end if;
 -- Existing legacy attributions cannot also receive a second referral programme.
 if exists(select 1 from growth.referral_attributions where referred_guest_id=uid) then raise exception 'already_referred'; end if;
 insert into referral_tree.edges(child_id,parent_id) values(uid,parent);
end $$;

create function public.referral_tree_dashboard() returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := referral_tree.actor(); s referral_tree.settings; c text; result jsonb;
begin
 select * into s from referral_tree.settings;
 if s.enabled then
   insert into referral_tree.codes(user_id,code) values(uid,upper(replace(gen_random_uuid()::text,'-',''))) on conflict(user_id) do nothing;
 end if;
 select code into c from referral_tree.codes where user_id=uid;
 with recursive members as (
  select e.child_id as id,p.nickname,p.role,1 as level,e.parent_id,p.nickname::text as tree_path from referral_tree.edges e
  join public.profiles p on p.id=e.child_id where e.parent_id=uid
  union all
  select e.child_id,p.nickname,p.role,m.level+1,e.parent_id,m.tree_path || '/' || p.nickname
  from members m join referral_tree.edges e on e.parent_id=m.id join public.profiles p on p.id=e.child_id
 ), recent as (select id,created_at,amount_paisa,status,level from referral_tree.ledger where beneficiary_id=uid order by created_at desc,id limit 100)
 select jsonb_build_object('enabled',s.enabled,'indirect_enabled',s.indirect_enabled,'direct_bps',s.direct_bps,'indirect_bps',s.indirect_bps,'lifetime',true,'code',c,
  'parent',(select p.nickname from referral_tree.edges e join public.profiles p on p.id=e.parent_id where e.child_id=uid),
  'members',coalesce((select jsonb_agg(to_jsonb(m) order by m.tree_path,m.id) from members m),'[]'::jsonb),
  'entries',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id) from recent r),'[]'::jsonb),
  'held_paisa',(select coalesce(sum(amount_paisa),0) from referral_tree.ledger where beneficiary_id=uid and status='held'),
  'released_paisa',(select coalesce(sum(amount_paisa),0) from referral_tree.ledger where beneficiary_id=uid and status='released')) into result;
 return result;
end $$;

-- A single private source for normal/direct and settled booking sessions.
create view referral_tree.sessions as
 select dp.id,'dispatch'::text as session_kind,dp.caller_id,dp.listener_id,dp.media_at,dp.closed_at,dp.paid_seconds
 from public.cash_dispatches dp where dp.state='closed' and dp.media_at is not null and dp.free_offer_id is null
 and exists(select 1 from public.cash_ledger l where l.source=dp.id and l.kind='charge' and l.user_id=dp.caller_id and l.paisa<0)
 union all
 select b.id,'booking',b.guest_id,b.listener_id,greatest(b.guest_joined_at,b.listener_joined_at),st.settled_at,st.chargeable_seconds
 from booking.bookings b join booking.settlements st on st.booking_id=b.id
 where b.status='completed' and st.outcome='completed' and st.connected_seconds>0
 and b.guest_joined_at is not null and b.listener_joined_at is not null;
revoke all on referral_tree.sessions from public,anon,authenticated;

create function referral_tree.net(p_dispatch uuid,p_expense bigint,p_kind text default 'dispatch') returns bigint language sql stable security definer set search_path='' as $$
 select greatest(0,coalesce(sum(case when kind='charge' then -paisa when kind in ('earning','refund') then -greatest(0,paisa) else 0 end),0)-p_expense)::bigint
 from (
 select l.kind,l.paisa from public.cash_ledger l where p_kind='dispatch' and l.source=p_dispatch
 union all
 select m.ledger_kind,m.paisa from booking.money_events m where p_kind='booking' and m.booking_id=p_dispatch
 ) money
$$;

create function public.admin_referral_tree_settings(p_enabled boolean,p_indirect boolean,p_direct_bps integer,p_indirect_bps integer,p_expense integer,p_budget bigint,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform admin_core.require('rewards.manage');
 if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'reason_required'; end if;
 perform pg_advisory_xact_lock(1912601);
 if p_enabled and exists(select 1 from growth.feature_flags where key='opportunity.referral_rewards_enabled' and enabled) then raise exception 'legacy_referrals_must_be_off'; end if;
 update referral_tree.settings set enabled=p_enabled,indirect_enabled=p_indirect,direct_bps=p_direct_bps,indirect_bps=p_indirect_bps,
  expense_per_minute_paisa=p_expense,budget_paisa=p_budget;
 insert into referral_tree.audit(actor,action,reason,details) values(auth.uid(),'settings',p_reason,(select to_jsonb(s) from referral_tree.settings s));
end $$;

-- Auditable accrual. Existing billing functions are untouched.
create function referral_tree.accrue(p_actor uuid,p_reason text) returns integer language plpgsql security definer set search_path='' as $$
declare s referral_tree.settings; d record; e record; expense bigint; net bigint; reward bigint; needed bigint; used bigint; n integer:=0;
begin
 if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'reason_required'; end if;
 perform pg_advisory_xact_lock(1912601);
 select * into s from referral_tree.settings;
 if not s.enabled then return 0; end if;
 if exists(select 1 from growth.feature_flags where key='opportunity.referral_rewards_enabled' and enabled) then raise exception 'legacy_referrals_must_be_off'; end if;
 select coalesce(sum(amount_paisa),0) into used from referral_tree.ledger where status<>'reversed';
 for d in select dp.* from referral_tree.sessions dp where dp.caller_id<>dp.listener_id
   and dp.closed_at<now()-interval '1 minute'
   and not exists(select 1 from referral_tree.processed pr where pr.dispatch_id=dp.id and pr.session_kind=dp.session_kind)
   and exists(select 1 from referral_tree.edges ed where ed.child_id in (dp.caller_id,dp.listener_id) and dp.media_at>=ed.claimed_at)
   order by dp.closed_at,dp.id limit 200 loop
   expense:=ceil(coalesce(d.paid_seconds,0)/60.0)::bigint*s.expense_per_minute_paisa;
   net:=referral_tree.net(d.id,expense,d.session_kind);
   if net<=0 then
     insert into referral_tree.processed(dispatch_id,session_kind) values(d.id,d.session_kind); continue;
   end if;
   with direct as (
     select ed.child_id,ed.parent_id from referral_tree.edges ed where ed.child_id in (d.caller_id,d.listener_id) and d.media_at>=ed.claimed_at
   ), candidates as (
     select parent_id,s.direct_bps as rate from direct
     union all select up.parent_id,s.indirect_bps from direct dr join referral_tree.edges up on up.child_id=dr.parent_id where s.indirect_enabled and d.media_at>=up.claimed_at
   ) select coalesce(sum(floor(net::numeric*rate/10000)),0) into needed from candidates
      where parent_id not in (d.caller_id,d.listener_id) and not support_private.is_blocked(parent_id);
   if s.budget_paisa is not null and used+needed>s.budget_paisa then exit; end if;
   -- Owner-approved: each participant path earns on the full platform net pool.
   for e in with direct as (
     select ed.child_id,ed.parent_id from referral_tree.edges ed where ed.child_id in (d.caller_id,d.listener_id) and d.media_at>=ed.claimed_at
   ) select child_id,parent_id,1 as level,s.direct_bps as rate from direct
     union all select dr.child_id,up.parent_id,2,s.indirect_bps from direct dr join referral_tree.edges up on up.child_id=dr.parent_id
     where s.indirect_enabled and d.media_at>=up.claimed_at
   loop
     if e.parent_id in (d.caller_id,d.listener_id) or support_private.is_blocked(e.parent_id) then continue; end if;
     reward:=floor((net)::numeric*e.rate/10000)::bigint;
     if reward<=0 then continue; end if;
     insert into referral_tree.ledger(dispatch_id,session_kind,beneficiary_id,referred_id,level,base_paisa,rate_bps,amount_paisa,expense_paisa,net_snapshot)
       values(d.id,d.session_kind,e.parent_id,e.child_id,e.level,net,e.rate,reward,expense,net);
     used:=used+reward; n:=n+1;
   end loop;
   insert into referral_tree.processed(dispatch_id,session_kind) values(d.id,d.session_kind);
 end loop;
 if n>0 or p_actor is not null then
  insert into referral_tree.audit(actor,action,reason,details) values(p_actor,'accrue',p_reason,jsonb_build_object('count',n));
 end if;
 return n;
end $$;

create function public.admin_referral_tree_accrue(p_reason text) returns integer language plpgsql security definer set search_path='' as $$
begin
 perform admin_core.require('rewards.manage');
 return referral_tree.accrue(auth.uid(),p_reason);
end $$;

create function public.admin_referral_tree_review(p_id uuid,p_approve boolean,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare r referral_tree.ledger; s referral_tree.settings;
begin
 perform admin_core.require('rewards.manage');
 if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'reason_required'; end if;
 perform pg_advisory_xact_lock(1912601);
 select * into r from referral_tree.ledger where id=p_id for update;
 if not found or r.status<>'held' then raise exception 'not_held'; end if;
 select * into s from referral_tree.settings;
 if p_approve then
  if not s.enabled or (r.level=2 and not s.indirect_enabled) or support_private.is_blocked(r.beneficiary_id) then raise exception 'not_eligible'; end if;
  if referral_tree.net(r.dispatch_id,r.expense_paisa,r.session_kind)<>r.net_snapshot then raise exception 'net_changed_reject_and_review'; end if;
  if growth.role_of(r.beneficiary_id)='b' and not growth.kyc_verified(r.beneficiary_id) then raise exception 'kyc_required'; end if;
  perform support_private.cash_post(r.beneficiary_id,'bonus',r.amount_paisa,r.id,'রেফারেল কমিশন');
 end if;
 update referral_tree.ledger set status=case when p_approve then 'released' else 'reversed' end,released_at=case when p_approve then now() end where id=p_id;
 insert into referral_tree.audit(actor,action,reason,details) values(auth.uid(),case when p_approve then 'release' else 'reject' end,p_reason,to_jsonb(r));
end $$;

create function public.admin_referral_tree_report(p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform admin_core.require('rewards.read');
 select jsonb_build_object('settings',(select to_jsonb(s) from referral_tree.settings s),
 'entries',coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id) from (
  select l.*,p.nickname from referral_tree.ledger l join public.profiles p on p.id=l.beneficiary_id order by l.created_at desc,l.id limit 51 offset greatest(0,p_offset)
 ) q),'[]'::jsonb),'members',(select count(*) from referral_tree.edges),
 'tree',coalesce((select jsonb_agg(jsonb_build_object('id',e.child_id,'nickname',c.nickname,'role',c.role,'parent',p.nickname) order by e.claimed_at,e.child_id)
 from referral_tree.edges e join public.profiles c on c.id=e.child_id join public.profiles p on p.id=e.parent_id),'[]'::jsonb),
 'held_paisa',(select coalesce(sum(amount_paisa),0) from referral_tree.ledger where status='held'),
 'released_paisa',(select coalesce(sum(amount_paisa),0) from referral_tree.ledger where status='released')) into result;
 return result;
end $$;

revoke all on all functions in schema referral_tree from public,anon,authenticated;
revoke all on function public.referral_tree_claim(text),public.referral_tree_dashboard(),public.admin_referral_tree_settings(boolean,boolean,integer,integer,integer,bigint,text),public.admin_referral_tree_accrue(text),public.admin_referral_tree_review(uuid,boolean,text),public.admin_referral_tree_report(integer) from public,anon;
grant execute on function public.referral_tree_claim(text),public.referral_tree_dashboard(),public.admin_referral_tree_settings(boolean,boolean,integer,integer,integer,bigint,text),public.admin_referral_tree_accrue(text),public.admin_referral_tree_review(uuid,boolean,text),public.admin_referral_tree_report(integer) to authenticated;
-- Scheduled accrual only creates held entries. Wallet release requires finance approval.
select cron.schedule('opurnota-referral-accrual','*/5 * * * *',
 $job$select referral_tree.accrue(null,'Scheduled referral accrual');$job$);
commit;
