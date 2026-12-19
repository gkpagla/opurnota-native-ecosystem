-- Additive, sandbox first. No legacy billing function or referral reward is modified.
begin;
create schema referral_tree;
revoke all on schema referral_tree from public, anon, authenticated;
create table referral_tree.settings (
 id boolean primary key default true check(id), enabled boolean not null default false,
 indirect_enabled boolean not null default false, legal_reference text,
 direct_bps integer not null default 500 check(direct_bps between 0 and 500),
 indirect_bps integer not null default 100 check(indirect_bps between 0 and 100),
 months integer not null default 12 check(months between 1 and 12),
 expense_per_minute_paisa integer not null default 0 check(expense_per_minute_paisa >= 0),
 budget_paisa bigint not null default 0 check(budget_paisa >= 0),
 check(not indirect_enabled or length(btrim(coalesce(legal_reference,''))) >= 10)
);
insert into referral_tree.settings(id) values(true);
create table referral_tree.codes (
 user_id uuid primary key references public.profiles(id), code text not null unique
);
create table referral_tree.edges (
 child_id uuid primary key references public.profiles(id), parent_id uuid not null references public.profiles(id),
 claimed_at timestamptz not null default now(), expires_at timestamptz not null,
 check(child_id <> parent_id), check(expires_at > claimed_at)
);
create index referral_tree_parent on referral_tree.edges(parent_id);
create table referral_tree.ledger (
 id uuid primary key default gen_random_uuid(), dispatch_id uuid not null references public.cash_dispatches(id),
 beneficiary_id uuid not null references public.profiles(id), referred_id uuid not null references public.profiles(id),
 level integer not null check(level in (1,2)), base_paisa bigint not null check(base_paisa>0),
 rate_bps integer not null check(rate_bps between 0 and 500), amount_paisa bigint not null check(amount_paisa>0),
 status text not null default 'held' check(status in ('held','released','reversed')),
 expense_paisa bigint not null, net_snapshot bigint not null,
 created_at timestamptz not null default now(), released_at timestamptz,
 unique(dispatch_id,beneficiary_id,referred_id,level)
);
create index referral_tree_ledger_user on referral_tree.ledger(beneficiary_id,created_at desc);
create table referral_tree.processed (dispatch_id uuid primary key references public.cash_dispatches(id), evaluated_at timestamptz not null default now());
create table referral_tree.audit (
 id bigint generated always as identity primary key, actor uuid not null, action text not null,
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
 if exists(select 1 from referral_tree.edges where child_id=uid) then raise exception 'already_referred'; end if;
 if not exists(select 1 from public.profiles where id=uid and created_at>now()-interval '30 days') then raise exception 'claim_window_over'; end if;
 if exists(with recursive ancestors as (
   select parent_id from referral_tree.edges where child_id=parent
   union select e.parent_id from referral_tree.edges e join ancestors a on e.child_id=a.parent_id
 ) select 1 from ancestors where parent_id=uid) then raise exception 'referral_cycle'; end if;
 -- Existing legacy attributions cannot also receive a second referral programme.
 if exists(select 1 from growth.referral_attributions where referred_guest_id=uid) then raise exception 'already_referred'; end if;
 insert into referral_tree.edges(child_id,parent_id,expires_at) values(uid,parent,now()+make_interval(months=>s.months));
end $$;

create function public.referral_tree_dashboard() returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := referral_tree.actor(); s referral_tree.settings; c text; result jsonb;
begin
 select * into s from referral_tree.settings;
 if s.enabled then
   insert into referral_tree.codes(user_id,code) values(uid,upper(replace(gen_random_uuid()::text,'-',''))) on conflict(user_id) do nothing;
 end if;
 select code into c from referral_tree.codes where user_id=uid;
 with members as (
  select e.child_id as id,p.nickname,p.role,1 as level,e.parent_id,e.expires_at from referral_tree.edges e
  join public.profiles p on p.id=e.child_id where e.parent_id=uid
  union all
  select e.child_id,p.nickname,p.role,2,e.parent_id,least(e.expires_at,d.expires_at) from referral_tree.edges d
  join referral_tree.edges e on e.parent_id=d.child_id join public.profiles p on p.id=e.child_id where d.parent_id=uid
 ), recent as (select id,created_at,amount_paisa,status,level from referral_tree.ledger where beneficiary_id=uid order by created_at desc,id limit 100)
 select jsonb_build_object('enabled',s.enabled,'indirect_enabled',s.indirect_enabled,'direct_bps',s.direct_bps,'indirect_bps',s.indirect_bps,'months',s.months,'code',c,
  'parent',(select p.nickname from referral_tree.edges e join public.profiles p on p.id=e.parent_id where e.child_id=uid),
  'members',coalesce((select jsonb_agg(to_jsonb(m) order by m.level,m.nickname,m.id) from members m),'[]'::jsonb),
  'entries',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id) from recent r),'[]'::jsonb),
  'held_paisa',(select coalesce(sum(amount_paisa),0) from referral_tree.ledger where beneficiary_id=uid and status='held'),
  'released_paisa',(select coalesce(sum(amount_paisa),0) from referral_tree.ledger where beneficiary_id=uid and status='released')) into result;
 return result;
end $$;

-- Only settled charged dispatches; refunds and all listener earnings are deducted.
create function referral_tree.net(p_dispatch uuid,p_expense bigint) returns bigint language sql stable security definer set search_path='' as $$
 select greatest(0,coalesce(sum(case when l.kind='charge' then -l.paisa when l.kind in ('earning','refund') then -greatest(0,l.paisa) else 0 end),0)-p_expense)::bigint
 from public.cash_ledger l where l.source=p_dispatch
$$;

create function public.admin_referral_tree_settings(p_enabled boolean,p_indirect boolean,p_direct_bps integer,p_indirect_bps integer,p_months integer,p_expense integer,p_budget bigint,p_legal text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform admin_core.require('rewards.manage');
 if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'reason_required'; end if;
 perform pg_advisory_xact_lock(1912601);
 if p_enabled and exists(select 1 from growth.feature_flags where key='opportunity.referral_rewards_enabled' and enabled) then raise exception 'legacy_referrals_must_be_off'; end if;
 update referral_tree.settings set enabled=p_enabled,indirect_enabled=p_indirect,direct_bps=p_direct_bps,indirect_bps=p_indirect_bps,
  months=p_months,expense_per_minute_paisa=p_expense,budget_paisa=p_budget,legal_reference=nullif(btrim(p_legal),'');
 insert into referral_tree.audit(actor,action,reason,details) values(auth.uid(),'settings',p_reason,(select to_jsonb(s) from referral_tree.settings s));
end $$;

-- Manual, auditable batch generation. No cron or billing hook changes.
create function public.admin_referral_tree_accrue(p_reason text) returns integer language plpgsql security definer set search_path='' as $$
declare s referral_tree.settings; d record; e record; expense bigint; net bigint; bases bigint; total bigint; reward bigint; used bigint; n integer:=0;
begin
 perform admin_core.require('rewards.manage');
 if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'reason_required'; end if;
 perform pg_advisory_xact_lock(1912601);
 select * into s from referral_tree.settings;
 if not s.enabled then raise exception 'referral_disabled'; end if;
 if exists(select 1 from growth.feature_flags where key='opportunity.referral_rewards_enabled' and enabled) then raise exception 'legacy_referrals_must_be_off'; end if;
 select coalesce(sum(amount_paisa),0) into used from referral_tree.ledger where status<>'reversed';
 for d in select dp.* from public.cash_dispatches dp where dp.state='closed' and dp.media_at is not null
   and dp.caller_id<>dp.listener_id and dp.closed_at<now()-interval '7 days' and dp.free_offer_id is null
   and not exists(select 1 from referral_tree.processed pr where pr.dispatch_id=dp.id)
   and exists(select 1 from referral_tree.edges ed where ed.child_id in (dp.caller_id,dp.listener_id) and dp.media_at>=ed.claimed_at and dp.closed_at<ed.expires_at)
   and exists(select 1 from public.cash_ledger cl where cl.source=dp.id and cl.kind='charge' and cl.user_id=dp.caller_id and cl.paisa<0)
   order by dp.closed_at,dp.id limit 200 loop
   expense:=ceil(coalesce(d.paid_seconds,0)/60.0)::bigint*s.expense_per_minute_paisa;
   net:=referral_tree.net(d.id,expense);
   if net<=0 then
     insert into referral_tree.processed(dispatch_id) values(d.id); continue;
   end if;
   if used+ceil(net::numeric*(s.direct_bps+case when s.indirect_enabled then s.indirect_bps else 0 end)/10000)>s.budget_paisa then exit; end if;
   select count(*) into bases from referral_tree.edges ed where ed.child_id in (d.caller_id,d.listener_id) and d.media_at>=ed.claimed_at and d.closed_at<ed.expires_at;
   -- Split the same net pool between the two participants when both were referred.
   for e in with direct as (
     select ed.child_id,ed.parent_id,ed.expires_at from referral_tree.edges ed where ed.child_id in (d.caller_id,d.listener_id) and d.media_at>=ed.claimed_at and d.closed_at<ed.expires_at
   ) select child_id,parent_id,1 as level,s.direct_bps as rate from direct
     union all select dr.child_id,up.parent_id,2,s.indirect_bps from direct dr join referral_tree.edges up on up.child_id=dr.parent_id
     where s.indirect_enabled and d.media_at>=up.claimed_at and d.closed_at<up.expires_at
   loop
     if e.parent_id in (d.caller_id,d.listener_id) or support_private.is_blocked(e.parent_id) then continue; end if;
     reward:=floor((net/bases)::numeric*e.rate/10000)::bigint;
     if reward<=0 or used+reward>s.budget_paisa then continue; end if;
     insert into referral_tree.ledger(dispatch_id,beneficiary_id,referred_id,level,base_paisa,rate_bps,amount_paisa,expense_paisa,net_snapshot)
       values(d.id,e.parent_id,e.child_id,e.level,net/bases,e.rate,reward,expense,net);
     used:=used+reward; n:=n+1;
   end loop;
   insert into referral_tree.processed(dispatch_id) values(d.id);
 end loop;
 insert into referral_tree.audit(actor,action,reason,details) values(auth.uid(),'accrue',p_reason,jsonb_build_object('count',n));
 return n;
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
  if referral_tree.net(r.dispatch_id,r.expense_paisa)<>r.net_snapshot then raise exception 'net_changed_reject_and_review'; end if;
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
 'held_paisa',(select coalesce(sum(amount_paisa),0) from referral_tree.ledger where status='held'),
 'released_paisa',(select coalesce(sum(amount_paisa),0) from referral_tree.ledger where status='released')) into result;
 return result;
end $$;

revoke all on all functions in schema referral_tree from public,anon,authenticated;
revoke all on function public.referral_tree_claim(text),public.referral_tree_dashboard(),public.admin_referral_tree_settings(boolean,boolean,integer,integer,integer,integer,bigint,text,text),public.admin_referral_tree_accrue(text),public.admin_referral_tree_review(uuid,boolean,text),public.admin_referral_tree_report(integer) from public,anon;
grant execute on function public.referral_tree_claim(text),public.referral_tree_dashboard(),public.admin_referral_tree_settings(boolean,boolean,integer,integer,integer,integer,bigint,text,text),public.admin_referral_tree_accrue(text),public.admin_referral_tree_review(uuid,boolean,text),public.admin_referral_tree_report(integer) to authenticated;
commit;
