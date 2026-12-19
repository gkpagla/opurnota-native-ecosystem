import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
let checks = 0;
async function value(sql) { return (await db.query(sql)).rows[0]?.v; }
async function equal(sql, expected) { assert.equal(await value(sql), expected); checks++; }
async function rejects(sql, message) { await assert.rejects(() => db.query(sql), message); checks++; }
await db.exec(`
create role anon; create role authenticated;
create schema cron; create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
create schema booking;
create table booking.bookings(id uuid primary key,guest_id uuid,listener_id uuid,status text,guest_joined_at timestamptz,listener_joined_at timestamptz);
create table booking.settlements(booking_id uuid,outcome text,connected_seconds integer,chargeable_seconds integer,settled_at timestamptz);
create table booking.money_events(booking_id uuid,ledger_kind text,paisa bigint);
create schema auth; create schema growth; create schema support_private; create schema admin_core;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create table public.profiles(id uuid primary key, nickname text,role text,created_at timestamptz default now());
create table public.cash_dispatches(id uuid primary key,caller_id uuid,listener_id uuid,media_at timestamptz,closed_at timestamptz,state text,paid_seconds integer,free_offer_id uuid);
create table public.cash_ledger(user_id uuid,kind text,paisa bigint,source uuid);
create table growth.referral_attributions(referred_guest_id uuid);
create table growth.feature_flags(key text,enabled boolean);
create function support_private.is_blocked(uuid) returns boolean language sql as $$select false$$;
create function growth.role_of(uuid) returns text language sql as $$select role from public.profiles where id=$1$$;
create function growth.kyc_verified(uuid) returns boolean language sql as $$select coalesce(current_setting('test.kyc',true),'yes')<>'no'$$;
create function admin_core.require(text) returns void language plpgsql as $$begin
if coalesce(current_setting('test.admin',true),'no')<>'yes' then raise exception 'denied' using errcode='42501';end if;end$$;
create function support_private.cash_post(uuid,text,bigint,uuid,text) returns void language sql as $$insert into public.cash_ledger values($1,$2,$3,$4)$$;
insert into public.profiles(id,nickname,role) values
 ('00000000-0000-0000-0000-000000000001','Maya','b'),
 ('00000000-0000-0000-0000-000000000002','Rima','b'),
 ('00000000-0000-0000-0000-000000000003','Ali','a'),
 ('00000000-0000-0000-0000-000000000004','Other','b');
set test.uid='00000000-0000-0000-0000-000000000001';
`);
await db.exec(await readFile(new URL('../../supabase/sandbox/migrations/20261219160000_referral_tree.sql', import.meta.url),'utf8'));
await equal(`select (public.referral_tree_dashboard()->>'enabled')::boolean v`,false);
await rejects(`select public.admin_referral_tree_report()`,/denied/);
await rejects(`select public.referral_tree_claim('X')`,/disabled/);
await db.exec(`set test.admin='yes'`);
await rejects(`select public.admin_referral_tree_settings(true,true,501,100,100,null,'test change')`,/check constraint/);
await db.exec(`select public.admin_referral_tree_settings(true,true,500,100,100,null,'test change');
select public.referral_tree_dashboard();
set test.uid='00000000-0000-0000-0000-000000000002';
select public.referral_tree_claim((select code from referral_tree.codes where user_id='00000000-0000-0000-0000-000000000001'));
select public.referral_tree_dashboard();
set test.uid='00000000-0000-0000-0000-000000000003';
select public.referral_tree_claim((select code from referral_tree.codes where user_id='00000000-0000-0000-0000-000000000002'));
select public.referral_tree_dashboard();`);
await rejects(`select public.referral_tree_claim('WRONG')`,/invalid_code/);
await db.exec(`set test.uid='00000000-0000-0000-0000-000000000001'`);
await rejects(`select public.referral_tree_claim((select code from referral_tree.codes where user_id=auth.uid()))`,/invalid_code/);
await rejects(`select public.referral_tree_claim((select code from referral_tree.codes where user_id='00000000-0000-0000-0000-000000000003'))`,/cycle/);
await equal(`select jsonb_array_length(public.referral_tree_dashboard()->'members') v`,2);
await db.exec(`update referral_tree.edges set claimed_at=now()-interval '15 days';
insert into public.cash_dispatches values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004',now()-interval '8 days 1 minute',now()-interval '8 days','closed',60,null);
insert into public.cash_ledger values
('00000000-0000-0000-0000-000000000003','charge',-20000,'10000000-0000-0000-0000-000000000001'),
('00000000-0000-0000-0000-000000000004','earning',9900,'10000000-0000-0000-0000-000000000001');`);
await equal(`select public.admin_referral_tree_accrue('test accrual') v`,2);
await equal(`select sum(amount_paisa)::int v from referral_tree.ledger`,600);
await equal(`select public.admin_referral_tree_accrue('test duplicate') v`,0);
await equal(`select sum(amount_paisa)::int v from referral_tree.ledger where level=2`,100);
await db.exec(`set test.kyc='no'`);
await rejects(`select public.admin_referral_tree_review((select id from referral_tree.ledger where level=1),true,'test approve')`,/kyc/);
await db.exec(`set test.kyc='yes'; select public.admin_referral_tree_review((select id from referral_tree.ledger where level=1),true,'test approve')`);
await equal(`select sum(paisa)::int v from public.cash_ledger where kind='bonus'`,500);
await rejects(`select public.admin_referral_tree_review((select id from referral_tree.ledger where level=1),true,'test duplicate')`,/not_held/);
await db.exec(`insert into public.cash_ledger values('00000000-0000-0000-0000-000000000003','refund',100,'10000000-0000-0000-0000-000000000001')`);
await rejects(`select public.admin_referral_tree_review((select id from referral_tree.ledger where level=2),true,'test refund')`,/net_changed/);
await db.exec(`select public.admin_referral_tree_review((select id from referral_tree.ledger where level=2),false,'test reject')`);
await equal(`select count(*)::int v from referral_tree.ledger where status='reversed'`,1);
await db.exec(`set test.uid='00000000-0000-0000-0000-000000000004'`);
await equal(`select jsonb_array_length(public.referral_tree_dashboard()->'members') v`,0);
await equal(`select jsonb_array_length(public.referral_tree_dashboard()->'entries') v`,0);
await equal(`select has_table_privilege('authenticated','referral_tree.ledger','SELECT') v`,false);
await equal(`select has_function_privilege('anon','public.referral_tree_dashboard()','EXECUTE') v`,false);
// Both call participants have direct referrers: share one net pool.
await db.exec(`insert into referral_tree.edges(child_id,parent_id,claimed_at) values('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',now()-interval '15 days');
insert into public.cash_dispatches select '10000000-0000-0000-0000-000000000002',caller_id,listener_id,media_at,closed_at,state,paid_seconds,free_offer_id from public.cash_dispatches limit 1;
insert into public.cash_ledger values
('00000000-0000-0000-0000-000000000003','charge',-20000,'10000000-0000-0000-0000-000000000002'),
('00000000-0000-0000-0000-000000000004','earning',9900,'10000000-0000-0000-0000-000000000002');`);
await equal(`select public.admin_referral_tree_accrue('test split pool') v`,3);
await equal(`select sum(amount_paisa)::int v from referral_tree.ledger where dispatch_id='10000000-0000-0000-0000-000000000002'`,1100);
await equal(`select max(base_paisa)::int v from referral_tree.ledger where dispatch_id='10000000-0000-0000-0000-000000000002'`,10000);
await db.exec(`update referral_tree.settings set indirect_enabled=false;
insert into public.cash_dispatches select '10000000-0000-0000-0000-000000000003',caller_id,listener_id,media_at,closed_at,state,paid_seconds,free_offer_id from public.cash_dispatches limit 1;
insert into public.cash_ledger select user_id,kind,paisa,'10000000-0000-0000-0000-000000000003' from public.cash_ledger where source='10000000-0000-0000-0000-000000000002';`);
await equal(`select public.admin_referral_tree_accrue('test indirect off') v`,2);
await equal(`select count(*)::int v from referral_tree.ledger where level=2 and dispatch_id='10000000-0000-0000-0000-000000000003'`,0);
await db.exec(`insert into public.cash_dispatches select '10000000-0000-0000-0000-000000000004',caller_id,listener_id,media_at,closed_at,state,paid_seconds,free_offer_id from public.cash_dispatches limit 1;
insert into public.cash_ledger select user_id,kind,paisa,'10000000-0000-0000-0000-000000000004' from public.cash_ledger where source='10000000-0000-0000-0000-000000000002';
update referral_tree.settings set budget_paisa=1;`);
await equal(`select public.admin_referral_tree_accrue('test budget') v`,0);
await equal(`select count(*)::int v from referral_tree.processed where dispatch_id='10000000-0000-0000-0000-000000000004'`,0);
await db.exec(`update referral_tree.settings set budget_paisa=1000000`);
await equal(`select public.admin_referral_tree_accrue('test budget retry') v`,2);
await db.exec(`insert into public.cash_dispatches select '10000000-0000-0000-0000-000000000005',caller_id,listener_id,media_at,closed_at,state,paid_seconds,'20000000-0000-0000-0000-000000000001' from public.cash_dispatches limit 1;
insert into public.cash_ledger select user_id,kind,paisa,'10000000-0000-0000-0000-000000000005' from public.cash_ledger where source='10000000-0000-0000-0000-000000000002';`);
await equal(`select public.admin_referral_tree_accrue('test free excluded') v`,0);
await db.exec(`update referral_tree.settings set enabled=false`);
await equal(`select public.admin_referral_tree_accrue('test disabled') v`,0);
await db.exec(`set test.admin='no'`);
await rejects(`select public.admin_referral_tree_review((select id from referral_tree.ledger where status='held' limit 1),true,'test access')`,/denied/);
await db.exec(`update referral_tree.settings set enabled=true,indirect_enabled=true,budget_paisa=null;
set test.admin='yes';
insert into booking.bookings values('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','completed',now()-interval '2 days',now()-interval '2 days');
insert into booking.settlements values('30000000-0000-0000-0000-000000000001','completed',60,60,now()-interval '1 day');
insert into booking.money_events values('30000000-0000-0000-0000-000000000001','charge',-21000),('30000000-0000-0000-0000-000000000001','refund',1000),('30000000-0000-0000-0000-000000000001','earning',9900);`);
await equal(`select public.admin_referral_tree_accrue('test booking') v`,3);
await equal(`select sum(amount_paisa)::int v from referral_tree.ledger where session_kind='booking'`,1100);
await equal(`select public.admin_referral_tree_accrue('test duplicate booking') v`,0);
// The direct link remains eligible after more than twelve months.
await db.exec(`update referral_tree.edges set claimed_at=now()-interval '3 years';
insert into public.cash_dispatches select '10000000-0000-0000-0000-000000000006',caller_id,listener_id,now()-interval '2 years',now()-interval '2 years'+interval '1 minute',state,paid_seconds,null from public.cash_dispatches limit 1;
insert into public.cash_ledger select user_id,kind,paisa,'10000000-0000-0000-0000-000000000006' from public.cash_ledger where source='10000000-0000-0000-0000-000000000002';`);
await equal(`select public.admin_referral_tree_accrue('test lifetime') v`,3);
await db.exec(`insert into public.profiles(id,nickname,role) values('00000000-0000-0000-0000-000000000005','Root','b');
insert into referral_tree.edges values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005',now()-interval '1 day');`);
await db.exec(`set test.uid='00000000-0000-0000-0000-000000000005'`);
await equal(`select max((m->>'level')::int) v from jsonb_array_elements(public.referral_tree_dashboard()->'members') m`,3);
await equal(`select has_function_privilege('authenticated','referral_tree.accrue(uuid,text)','EXECUTE') v`,false);
await db.exec(`insert into public.cash_dispatches select '10000000-0000-0000-0000-000000000007',caller_id,listener_id,now()-interval '3 hours',now()-interval '2 hours',state,paid_seconds,null from public.cash_dispatches limit 1;
insert into public.cash_ledger select user_id,kind,paisa,'10000000-0000-0000-0000-000000000007' from public.cash_ledger where source='10000000-0000-0000-0000-000000000002';`);
await equal(`select public.admin_referral_tree_accrue('test full twelve percent') v`,4);
await equal(`select sum(amount_paisa)::int v from referral_tree.ledger where dispatch_id='10000000-0000-0000-0000-000000000007'`,1200);
await equal(`select sum(amount_paisa)::int v from referral_tree.ledger where dispatch_id='10000000-0000-0000-0000-000000000007' and level=1`,1000);
await equal(`select sum(amount_paisa)::int v from referral_tree.ledger where dispatch_id='10000000-0000-0000-0000-000000000007' and level=2`,200);
await db.close();
console.log(`${checks} referral checks passed using synthetic data`);
