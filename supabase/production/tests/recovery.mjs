// Disposable local PostgreSQL only. Uses the pinned sandbox-e2e dependency; no live URL accepted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import EmbeddedPostgres from '../../../tests/sandbox-e2e/node_modules/embedded-postgres/dist/index.js';
const root = new URL('../', import.meta.url);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'opurnota-recovery-'));
const cluster = new EmbeddedPostgres({databaseDir:path.join(temp,'data'),user:'postgres',password:'local-synthetic-only',port:55451,persistent:false,initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-c','listen_addresses=127.0.0.1','-c','unix_socket_directories='],onLog(e){if(process.env.RECOVERY_DEBUG) console.error(String(e));},onError(e){console.error(String(e));}});
let client; let started=false;
try {
  await cluster.initialise(); await cluster.start(); started=true;
  await cluster.createDatabase('recovery_test'); client=cluster.getPgClient('recovery_test'); await client.connect();
  await client.query(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA support_private; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE TABLE auth.identities(id uuid PRIMARY KEY);
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,nickname text); CREATE TABLE public.cash_wallets(id uuid PRIMARY KEY,balance bigint);
    CREATE TABLE public.cash_ledger(id uuid PRIMARY KEY,amount bigint); CREATE TABLE public.cash_offers(id uuid PRIMARY KEY,state text);
    CREATE TABLE public.booking_slots(id uuid PRIMARY KEY); CREATE TABLE public.bookings(id uuid PRIMARY KEY);
    INSERT INTO public.profiles VALUES ('00000000-0000-0000-0000-000000000001','synthetic');
    INSERT INTO public.cash_wallets VALUES ('00000000-0000-0000-0000-000000000001',100);
    CREATE FUNCTION public.cash_start_call(text,integer) RETURNS integer LANGUAGE sql AS 'SELECT 1';
    CREATE FUNCTION public.cash_incoming() RETURNS integer LANGUAGE sql AS 'SELECT 1';
    CREATE FUNCTION support_private.presence_reachable(uuid,timestamptz) RETURNS boolean LANGUAGE sql AS 'SELECT true';
    CREATE FUNCTION public.booking_extend(uuid,uuid) RETURNS integer LANGUAGE sql AS 'SELECT 1';
    CREATE FUNCTION public.admin_adjust_cash(uuid,uuid,bigint,text) RETURNS integer LANGUAGE sql AS 'SELECT 1';
    REVOKE ALL ON FUNCTION public.admin_adjust_cash(uuid,uuid,bigint,text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.admin_adjust_cash(uuid,uuid,bigint,text) TO authenticated;`);
  const snapshot=fs.readFileSync(new URL('create-data-snapshot.sql',root),'utf8');
  const cleanup=fs.readFileSync(new URL('rollback/remove-native-objects.sql',root),'utf8');
  await client.query(snapshot);
  const {rows}=await client.query(`SELECT count(*)::int AS n FROM backup_20261216.manifest`); assert.equal(rows[0].n,8);
  for(const role of ['anon','authenticated','service_role']) {
    const {rows:r}=await client.query(`SELECT has_schema_privilege($1,'backup_20261216','USAGE') AS allowed`,[role]); assert.equal(r[0].allowed,false);
  }
  const {rows:rls}=await client.query(`SELECT bool_and(c.relrowsecurity) AS protected FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='backup_20261216' AND c.relkind='r'`); assert.equal(rls[0].protected,true);
  const {rows:copy}=await client.query(`SELECT balance FROM backup_20261216.public__cash_wallets`); assert.equal(copy[0].balance,'100');
  await client.query(`CREATE SCHEMA growth; CREATE TABLE growth.new_table(id integer);
    CREATE FUNCTION public.v3_my_break() RETURNS integer LANGUAGE sql AS 'SELECT 2';
    CREATE FUNCTION public.native_booking_extend(uuid) RETURNS integer LANGUAGE sql AS 'SELECT 2';
    CREATE OR REPLACE FUNCTION public.cash_start_call(text,integer) RETURNS integer LANGUAGE sql AS 'SELECT 2';
    REVOKE EXECUTE ON FUNCTION public.admin_adjust_cash(uuid,uuid,bigint,text) FROM authenticated;
    UPDATE public.cash_wallets SET balance=90;`);
  await client.query(cleanup);
  const {rows:result}=await client.query(`SELECT public.cash_start_call('audio',10) AS original, to_regnamespace('growth') IS NULL AS removed,
    to_regprocedure('public.native_booking_extend(uuid)') IS NULL AS native_removed,
    to_regprocedure('public.booking_extend(uuid,uuid)') IS NOT NULL AS booking_preserved,
    has_function_privilege('authenticated','public.admin_adjust_cash(uuid,uuid,bigint,text)','EXECUTE') AS grants_restored,
    (SELECT balance FROM public.cash_wallets LIMIT 1) AS current_balance,
    (SELECT balance FROM backup_20261216.public__cash_wallets LIMIT 1) AS snapshot_balance`);
  assert.deepEqual(result[0],{original:1,removed:true,native_removed:true,booking_preserved:true,grants_restored:true,current_balance:'90',snapshot_balance:'100'});
  // A changed unrelated live function must abort cleanup without dropping the new schema.
  await client.query(`CREATE SCHEMA growth; CREATE OR REPLACE FUNCTION public.booking_extend(uuid,uuid) RETURNS integer LANGUAGE sql AS 'SELECT 3';`);
  await assert.rejects(client.query(cleanup),/Live function drift/); await client.query('ROLLBACK');
  const {rows:guard}=await client.query(`SELECT to_regnamespace('growth') IS NOT NULL AS preserved`); assert.equal(guard[0].preserved,true);
  console.log('Recovery checks passed: consistent snapshot, private access/RLS, function+grant restore, protected booking overload, preserved live writes, drift abort.');
} finally {
  if(client) await client.end(); if(started) await cluster.stop(); fs.rmSync(temp,{recursive:true,force:true});
}
