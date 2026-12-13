import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const P=new URL('../current-live-parity', import.meta.url).pathname;
import EmbeddedPostgres from 'embedded-postgres';
const databaseDir=path.join(os.tmpdir(),`opurnota-native-push-${Date.now()}`);
const socketDir=fs.mkdtempSync(path.join(os.tmpdir(),'pg-'));
fs.chmodSync(socketDir,0o777);
const cluster=new EmbeddedPostgres({databaseDir,user:'postgres',password:'x',port:55449,persistent:false,
 initdbFlags:['--encoding=UTF8','--locale=C'],postgresFlags:['-c','listen_addresses=127.0.0.1','-c',`unix_socket_directories=${socketDir}`],onLog(){},onError(e){console.error(String(e))},createPostgresUser:true});
await cluster.initialise(); await cluster.start();
const c=cluster.getPgClient(); await c.connect();
try{
await c.query(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions; CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, phone text, banned_until timestamptz, deleted_at timestamptz, raw_user_meta_data jsonb DEFAULT '{}', raw_app_meta_data jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role' $$;
SET check_function_bodies=off;`);
const schema=fs.readFileSync(P+'/production-schema-reference.sql','utf8').replace(/(^[ \t]*\$function\$)[ \t]*$/gm,'$1;');
await c.query(schema);
for(const f of ['identities.sql','indexes.sql','view-options.sql','security.sql']) await c.query(fs.readFileSync(P+'/'+f,'utf8'));
// stubs for vault + pg_net
await c.query(`CREATE SCHEMA vault; CREATE TABLE vault.decrypted_secrets(name text, decrypted_secret text);
CREATE SCHEMA net; CREATE TABLE net.calls(url text, body jsonb, headers jsonb);
CREATE FUNCTION net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls VALUES(url,body,headers) RETURNING 1::bigint $$;
SET check_function_bodies=on;`);
await c.query(fs.readFileSync(new URL('../../supabase/sandbox/push/001_native_push.sql', import.meta.url),'utf8'));
console.log('PASS push SQL applies on live schema reference');
const L=crypto.randomUUID(), G=crypto.randomUUID(), S=crypto.randomUUID();
for(const [id,role,ph] of [[L,'b','01800000001'],[G,'a','01800000002']]){await c.query('INSERT INTO auth.users(id) VALUES($1)',[id]);await c.query("INSERT INTO public.profiles(id,nickname,phone,role,is_verified) VALUES($1,'n',$2,$3,true)",[id,ph,role]);}
await c.query('INSERT INTO auth.sessions(id,user_id) VALUES($1,$2)',[S,L]);
const as=async(id,sid,fn)=>{await c.query('BEGIN');await c.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:id,role:'authenticated',session_id:sid})]);await c.query('SET LOCAL ROLE authenticated');try{const r=await fn();await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}};
const tok='tok_'+'x'.repeat(40);
await assert.rejects(as(L,crypto.randomUUID(),()=>c.query("SELECT public.native_push_register($1,'listener','android')",[tok])),/Session required/);
await as(L,S,()=>c.query("SELECT public.native_push_register($1,'listener','android')",[tok]));
await assert.rejects(as(L,S,()=>c.query('SELECT * FROM native_push.devices')),/permission/);
console.log('PASS register needs a live session; table hidden from app users');
let r=await c.query('SELECT support_private.presence_reachable($1, now()-interval \'1 hour\') ok',[L]); assert.equal(r.rows[0].ok,true);
r=await c.query('SELECT support_private.presence_reachable($1, now()-interval \'1 hour\') ok',[G]); assert.equal(r.rows[0].ok,false);
console.log('PASS presence_reachable: native device counts, others unchanged');
// trigger: no vault secret -> no call, no error
const D=crypto.randomUUID();
await c.query("ALTER TABLE public.cash_offers DROP CONSTRAINT cash_offers_dispatch_id_fkey");
await c.query("INSERT INTO public.cash_offers VALUES($1,$2,$3,'audio',now()+interval '30 seconds','ringing')",[D,L,G]);
r=await c.query('SELECT count(*)::int n FROM net.calls'); assert.equal(r.rows[0].n,0);
await c.query("INSERT INTO vault.decrypted_secrets VALUES('opurnota_native_push_url','https://x/fn'),('opurnota_native_push_secret','s3')");
const D2=crypto.randomUUID();
await c.query("INSERT INTO public.cash_offers VALUES($1,$2,$3,'video',now()+interval '30 seconds','ringing')",[D2,L,G]);
await c.query("UPDATE public.cash_offers SET state='closed' WHERE dispatch_id=$1",[D2]);
await c.query("UPDATE public.cash_offers SET state='closed' WHERE dispatch_id=$1",[D2]);
r=await c.query('SELECT body FROM net.calls ORDER BY ctid');
assert.equal(r.rows.length,2); assert.equal(r.rows[0].body.type,'incoming_session'); assert.equal(r.rows[1].body.type,'session_closed');
assert.deepEqual(r.rows[0].body.tokens,[tok]);
console.log('PASS trigger sends incoming + closed once each, skips when unconfigured');
await c.query("DELETE FROM auth.sessions WHERE id=$1",[S]);
r=await c.query('SELECT support_private.presence_reachable($1, now()-interval \'1 hour\') ok',[L]); assert.equal(r.rows[0].ok,false);
console.log('PASS signed-out session stops ringing/reachability');
await as(L,S,()=>c.query("SELECT public.native_push_unregister($1)",[tok]));
} finally { await c.end(); await cluster.stop(); }
