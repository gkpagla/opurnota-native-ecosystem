// Sandbox end-to-end suite (plan step 10).
//
// Builds one throwaway local PostgreSQL with everything the native apps and admin will talk to:
//   live schema reference -> admin foundation migration -> V3 growth migrations (001, 003, 004, then 002 grants)
// then runs
//   1. the unchanged live parity + security suites from ../current-live-parity (104 checks), and
//   2. the end-to-end journeys in ./journeys with synthetic accounts only.
//
// No production or staging connection string is accepted. Nothing here changes app or business code.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { runParityTests } from '../current-live-parity/tests.mjs';
import { runSecurityAndPaymentTests } from '../current-live-parity/security-tests.mjs';
import { createWorld } from './journeys/world.mjs';

register('./ts-hooks.mjs', import.meta.url);

const root = fileURLToPath(new URL('.', import.meta.url));
const repo = path.join(root, '..', '..');
const parity = path.join(repo, 'tests', 'current-live-parity');
const adminMigrations = path.join(repo, 'supabase', 'sandbox', 'migrations');
const v3 = path.join(repo, 'supabase', 'sandbox', 'v3');
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');

const EXPECTED_LIVE_CHECKS = 104;
const only = process.env.E2E_ONLY ? new Set(process.env.E2E_ONLY.split(',')) : null;

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opurnota-e2e-pg-'));
const databaseDir = path.join(workDir, 'data');
const socketDir = path.join(workDir, 'socket');
fs.mkdirSync(socketDir);
if (process.getuid?.() === 0) {
  // embedded-postgres runs initdb as the postgres user when started as root.
  const { execFileSync } = await import('node:child_process');
  execFileSync('chown', ['-R', 'postgres', workDir]);
}
const cluster = new EmbeddedPostgres({
  databaseDir, user: 'postgres',
  password: 'synthetic-local-e2e-only', port: Number(process.env.E2E_PG_PORT ?? 55443),
  persistent: false,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', `unix_socket_directories=${socketDir}`],
  onLog() {}, onError(e) { if (process.env.PG_DEBUG) console.error(String(e)); },
});

const journeys = [
  ['registration', './journeys/01-registration-consent.mjs'],
  ['topup', './journeys/02-wallet-topup.mjs'],
  ['instant', './journeys/03-instant-session.mjs'],
  ['booking', './journeys/04-booking.mjs'],
  ['flags', './journeys/05-flags-locked.mjs'],
  ['rbac', './journeys/06-rbac-audit.mjs'],
  ['rewards', './journeys/07-rewards-referrals.mjs'],
  ['payout', './journeys/08-payout.mjs'],
  ['security', './journeys/09-security.mjs'],
  ['chat', './journeys/10-chat.mjs'],
  ['callblocks', './journeys/11-call-blocks.mjs'],
  ['fullsession', './journeys/12-full-friendly-session.mjs'],
  ['fsswitch', './journeys/15-fs-independent-switch.mjs'],
  // before adminaccess: that journey ends by rolling the access-control migration back
  ['adminmessenger', './journeys/14-admin-messenger.mjs'],
  ['adminaccess', './journeys/13-admin-access.mjs'],
];

let client; let started = false; let world;
const summary = [];
try {
  await cluster.initialise();
  await cluster.start(); started = true;
  await cluster.createDatabase('sandbox_e2e');
  const newClient = () => cluster.getPgClient('sandbox_e2e');
  client = newClient();
  await client.connect();

  // Local stand-ins for the Supabase platform pieces (roles, auth schema, JWT claims).
  await client.query(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    CREATE SCHEMA cron; CREATE FUNCTION cron.schedule(text,text,text) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, phone text, banned_until timestamptz, deleted_at timestamptz, raw_user_meta_data jsonb DEFAULT '{}', raw_app_meta_data jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role' $$;
    SET check_function_bodies=off;
  `);
  await client.query(read(parity, 'production-schema-reference.sql').replace(/(^[ \t]*\$function\$)[ \t]*$/gm, '$1;'));
  await client.query(read(parity, 'identities.sql'));
  await client.query(read(parity, 'indexes.sql'));
  for (const rate of JSON.parse(read(parity, 'rates.json'))) {
    await client.query('INSERT INTO public.cash_rates(media,customer_paisa,listener_paisa) VALUES($1,$2,$3)', [rate.media, rate.customer_paisa, rate.listener_paisa]);
  }
  await client.query('SET check_function_bodies=on');

  // Remember what existed before the sandbox migrations, so their own grants can be restored after
  // the live security.sql (which starts with a blanket REVOKE) without parsing the migration files.
  await client.query(`CREATE TEMP TABLE e2e_live_objects AS
    SELECT 'proc' AS kind, oid FROM pg_proc UNION ALL SELECT 'class', oid FROM pg_class UNION ALL SELECT 'schema', oid FROM pg_namespace`);

  // Sandbox migrations in the same order as supabase/staging/apply.sh. Order matters: V3 004 REPLACES
  // cash_start_call/cash_incoming, and the later safety migration patches them again. So: admin files
  // before 20261215, then V3 (grants last), then every later sandbox migration.
  const EARLY_BEFORE = '20261215';
  const adminFiles = fs.readdirSync(adminMigrations).filter((f) => f.endsWith('.sql')).sort();
  const early = adminFiles.filter((f) => f < EARLY_BEFORE);
  const late = adminFiles.filter((f) => f >= EARLY_BEFORE);
  const v3Files = fs.readdirSync(v3).filter((f) => f.endsWith('.sql')).sort();
  const v3Ordered = [...v3Files.filter((f) => !f.includes('grants')), ...v3Files.filter((f) => f.includes('grants'))];
  for (const file of early) await client.query(read(adminMigrations, file));
  for (const file of v3Ordered) await client.query(read(v3, file));
  // Guest free mode (live migrations in supabase/migrations) adds cash_dispatches.free_offer_id, which the referral tree reads.
  const liveDir = path.join(repo, 'supabase', 'migrations');
  for (const file of ['20261219130000_guest_free_mode.sql', '20261220083000_guest_free_offer_daily_limit.sql', '20261220091500_app_popups.sql', '20261220230000_guest_free_to_paid.sql']) {
    await client.query(read(liveDir, file));
  }
  for (const file of late) await client.query(read(adminMigrations, file));
  console.log(`PASS sandbox built (staging order): live schema reference + ${early.join(', ')} + v3 ${v3Ordered.join(', ')} + ${late.join(', ')}`);

  // Both patches to the live dispatch functions must survive the build: V3 Break (004) and safety blocked pair.
  for (const fn of ['public.cash_start_call(text,integer)', 'public.cash_incoming()']) {
    const body = (await client.query('SELECT prosrc FROM pg_proc WHERE oid = $1::regprocedure', [fn])).rows[0].prosrc;
    if (!body.includes('growth.on_break')) throw new Error(`${fn} lost the V3 Break condition`);
    if (!body.includes('is_blocked_pair')) throw new Error(`${fn} lost the safety blocked-pair condition`);
  }
  console.log('PASS cash_start_call and cash_incoming keep both the Break and the blocked-pair conditions');

  // 1. Live parity, unchanged. Must stay exactly 104 checks.
  const foundation = await runParityTests(client, newClient);
  await client.query(read(parity, 'view-options.sql'));
  const sandboxGrants = await snapshotSandboxGrants(client);
  await client.query(read(parity, 'security.sql'));
  // security.sql starts with a blanket REVOKE (live state). Put the sandbox objects' own grants back, as staging will have them.
  await client.query(sandboxGrants);
  const security = await runSecurityAndPaymentTests(client, newClient);
  const live = foundation + security;
  if (live !== EXPECTED_LIVE_CHECKS) throw new Error(`Expected ${EXPECTED_LIVE_CHECKS} unchanged live checks, got ${live}`);
  console.log(`PASS ${live} unchanged live parity and security checks with every sandbox migration present`);
  summary.push(['live parity (unchanged)', live]);
  // Staging applies security.sql BEFORE the sandbox migrations, so their revokes stay. Here security.sql ran after
  // them (for the unchanged live checks above), so re-apply the staff lock on the live admin RPCs (20261217000200).
  if ((await client.query("SELECT to_regprocedure('admin_core.lock_live_admin_rpcs()') IS NOT NULL ok")).rows[0].ok) {
    await client.query('SELECT admin_core.lock_live_admin_rpcs()');
  }

  // Live-only admin RPCs are not in this sandbox schema. Same-name stand-ins let the access-control
  // migration be applied exactly as it will run on live: it patches functions by name.
  const liveAdminFns = ['admin_account_closed','admin_activity_report','admin_adjust_cash','admin_agora_settings','admin_apply_booking_technical_refund','admin_booking_report','admin_cancel_booking','admin_cash_bonus_round','admin_cash_bonus_tiers','admin_cash_requests','admin_cash_set_bonus_tier','admin_cash_summary','admin_cash_summary_range','admin_earnings_summary','admin_group_ledger','admin_group_message','admin_kyc_status','admin_list_users','admin_payout_queue','admin_review_cash','admin_set_account_closed','admin_set_account_suspended','admin_set_cash_rate','admin_set_listener_rate','admin_set_user_blocked','admin_set_user_verified','admin_update_booking_settings','admin_user_activity','admin_user_profile','send_support_message','mark_support_read','admin_save_support_push','set_booking_slot_enabled','process_due_bookings','recover_booking_dues'];
  for (const fn of liveAdminFns) {
    const have = (await client.query("SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1", [fn])).rowCount;
    if (!have) {
      const guard = fn === 'send_support_message' || fn === 'mark_support_read'
        ? "IF auth.uid() IS NULL OR (auth.uid() IS DISTINCT FROM p_a AND NOT public.is_admin()) THEN RAISE EXCEPTION 'Support access required' USING ERRCODE='42501'; END IF;"
        : "IF public.is_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;";
      await client.query(`CREATE FUNCTION public.${fn}(p_a uuid DEFAULT NULL) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
BEGIN
  ${guard}
  RETURN 'stub';
END
$f$`);
      await client.query(`GRANT EXECUTE ON FUNCTION public.${fn}(uuid) TO authenticated`);
    }
  }
  // Live admin support/call RPCs already check a permission (users.read/users.manage); stand-ins mirror that.
  for (const [fn, perm] of [['admin_support_inbox','users.read'],['admin_support_resolve','users.manage'],['admin_call_request','users.manage'],['admin_screen_share_request','users.manage'],['admin_screen_share_status','users.manage'],['admin_screen_share_end','users.manage'],['admin_remove_own_support_message','users.manage'],['admin_send_temporary_payment_message','users.manage']]) {
    if ((await client.query("SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1", [fn])).rowCount) continue;
    await client.query(`CREATE FUNCTION public.${fn}(p_a uuid DEFAULT NULL) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
BEGIN
  PERFORM admin_core.require('${perm}');
  RETURN 'stub';
END
$f$`);
    await client.query(`GRANT EXECUTE ON FUNCTION public.${fn}(uuid) TO authenticated`);
  }
  await client.query('CREATE SCHEMA IF NOT EXISTS support_private');
  await client.query('CREATE TABLE IF NOT EXISTS support_private.admin_push_subscriptions(endpoint text primary key, admin_id uuid)');
  await client.query('CREATE TABLE IF NOT EXISTS auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid)');
  await client.query('CREATE TABLE IF NOT EXISTS auth.mfa_factors(id uuid primary key default gen_random_uuid(), user_id uuid)');
  await client.query(read(liveDir, '20261222210000_admin_access_control.sql'));
  console.log('PASS admin access-control migration applied on top of the full sandbox (after live security.sql)');

  // Supabase platform stand-ins for the Admin app messenger SQL (live-sql/37): Storage, Vault, pg_net (calls are logged, not sent).
  await client.query(`
    ALTER TABLE public.support_messages ADD COLUMN IF NOT EXISTS expires_at timestamptz;
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets(id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid DEFAULT auth.uid(), created_at timestamptz DEFAULT now());
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $f$;
    GRANT USAGE ON SCHEMA storage TO authenticated; GRANT SELECT, INSERT ON storage.objects TO authenticated;
    CREATE SCHEMA vault;
    CREATE TABLE vault.secrets(name text, decrypted_secret text);
    CREATE VIEW vault.decrypted_secrets AS SELECT * FROM vault.secrets;
    INSERT INTO vault.secrets VALUES ('opurnota_native_push_url', 'https://push.example.test'), ('opurnota_native_push_secret', 'synthetic');
    CREATE SCHEMA net;
    CREATE TABLE net.log(id bigserial PRIMARY KEY, body jsonb);
    CREATE FUNCTION net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE sql AS $f$ INSERT INTO net.log(body) VALUES (body) RETURNING id $f$;
  `);
  await client.query(read(path.join(repo, 'live-sql'), '37_admin_messenger.sql'));
  console.log('PASS Admin app messenger SQL (live-sql/37) applied');

  // 2. Journeys. Every earlier suite leaves listeners online; start each journey from a quiet directory.
  world = createWorld(client, newClient);
  for (const [name, file] of journeys) {
    if (only && !only.has(name)) continue;
    await client.query('UPDATE public.presence SET is_online=false');
    const mod = await import(file);
    const n = await mod.default(world);
    summary.push([name, n]);
  }

  // Global money invariant after every journey: each wallet equals the sum of its ledger rows.
  const drift = Number((await client.query('SELECT count(*) FROM public.cash_wallets w WHERE w.balance_paisa <> (SELECT coalesce(sum(l.paisa),0) FROM public.cash_ledger l WHERE l.user_id=w.user_id)')).rows[0].count);
  if (drift !== 0) throw new Error(`${drift} wallets do not match their ledger`);
  console.log('PASS every wallet still equals the sum of its ledger after all journeys');
  summary.push(['final ledger reconciliation', 1]);

  const total = summary.reduce((s, [, n]) => s + n, 0);
  console.log('\nSUMMARY');
  for (const [name, n] of summary) console.log(`  ${String(n).padStart(4)}  ${name}`);
  console.log(`TOTAL ${total} checks passed`);
  if (world?.knownIssues.length) {
    console.log(`\nKNOWN ISSUES (${world.knownIssues.length}, reported, not counted as passed):`);
    for (const k of world.knownIssues) console.log(`  - ${k}`);
  }
} catch (error) {
  console.error(JSON.stringify({ message: error?.message ?? String(error), position: error?.position, detail: error?.detail, context: error?.where, stack: error?.stack?.split('\n').slice(0, 5) }, null, 1));
  process.exitCode = 1;
} finally {
  if (client) await client.end();
  if (started) await cluster.stop();
  fs.rmSync(workDir, { recursive: true, force: true });
}

/**
 * SQL that restores, exactly, the privileges of every object the sandbox migrations created
 * (functions, tables/views/sequences, schemas), for the client roles. Live objects are left to security.sql.
 */
async function snapshotSandboxGrants(db) {
  const roles = 'PUBLIC, anon, authenticated, service_role';
  const { rows } = await db.query(`
    WITH objs AS (
      SELECT 'FUNCTION ' || p.oid::regprocedure::text AS target, coalesce(p.proacl, acldefault('f', p.proowner)) AS acl, p.proowner AS owner FROM pg_proc p
       WHERE p.oid NOT IN (SELECT oid FROM e2e_live_objects WHERE kind='proc')
         AND p.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace) AND p.prokind IN ('f','p')
      UNION ALL
      SELECT CASE WHEN c.relkind = 'S' THEN 'SEQUENCE ' ELSE 'TABLE ' END || c.oid::regclass::text,
             coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END::"char", c.relowner)), c.relowner FROM pg_class c
       WHERE c.oid NOT IN (SELECT oid FROM e2e_live_objects WHERE kind='class') AND c.relkind IN ('r','v','m','S','p','f')
         AND c.relnamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
         AND c.relpersistence <> 't'
      UNION ALL
      SELECT 'SCHEMA ' || quote_ident(n.nspname), coalesce(n.nspacl, acldefault('n', n.nspowner)), n.nspowner FROM pg_namespace n
       WHERE n.oid NOT IN (SELECT oid FROM e2e_live_objects WHERE kind='schema') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    )
    SELECT o.target,
           (SELECT string_agg(format('GRANT %s ON %s TO %s', a.privilege_type, o.target,
                     CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(a.grantee::regrole::text) END), '; ')
              FROM aclexplode(o.acl) a WHERE a.grantee <> o.owner) AS grants
      FROM objs o`);
  const sql = [];
  for (const r of rows) {
    sql.push(`REVOKE ALL ON ${r.target} FROM ${roles}`);
    if (r.grants) sql.push(r.grants);
  }
  return sql.length ? `${sql.join(';\n')};` : '';
}
