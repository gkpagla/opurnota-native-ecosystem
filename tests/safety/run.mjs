// Loads the live schema reference into a throwaway local PostgreSQL, applies the sandbox admin
// foundation, V3 growth (when present) and the safety migration on top, then checks the safety rules.
// Synthetic local database only. No production connection string is accepted.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { runSafetyTests } from './tests.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const parity = path.join(root, '..', 'current-live-parity');
const sandbox = path.join(root, '..', '..', 'supabase', 'sandbox');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opurnota-safety-pg-'));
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
  password: 'synthetic-local-safety-only', port: 55442,
  persistent: false,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', `unix_socket_directories=${socketDir}`],
  onLog() {}, onError() {},
});
let client;
let started = false;
try {
  await cluster.initialise();
  await cluster.start();
  started = true;
  await cluster.createDatabase('safety');
  client = cluster.getPgClient('safety');
  await client.connect();
  await client.query(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, phone text, banned_until timestamptz, deleted_at timestamptz, raw_user_meta_data jsonb DEFAULT '{}', raw_app_meta_data jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role' $$;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
    SET check_function_bodies=off;
  `);
  await client.query(read(parity, 'production-schema-reference.sql').replace(/(^[ \t]*\$function\$)[ \t]*$/gm, '$1;'));
  await client.query(read(parity, 'identities.sql'));
  await client.query(read(parity, 'view-options.sql'));
  await client.query(read(parity, 'security.sql'));
  for (const rate of JSON.parse(read(parity, 'rates.json'))) {
    await client.query('INSERT INTO public.cash_rates(media,customer_paisa,listener_paisa) VALUES($1,$2,$3)', [rate.media, rate.customer_paisa, rate.listener_paisa]);
  }
  await client.query('SET check_function_bodies=on');
  // 20261218000100 (separate audio/video call blocks) builds on the safety files and changes their call patches on purpose;
  // sandbox-e2e journey 11 tests it, so it is left out of this file's "exactly one added condition" proof.
  const migrations = fs.readdirSync(path.join(sandbox, 'migrations')).filter((f) => f.endsWith('.sql') && !f.includes('_call_block_')).sort();
  const v3Dir = path.join(sandbox, 'v3');
  const v3Sql = fs.existsSync(v3Dir) ? fs.readdirSync(v3Dir).filter((f) => f.endsWith('.sql')).sort() : [];
  const v3Files = [...v3Sql.filter((f) => !f.includes('grants')), ...v3Sql.filter((f) => f.includes('grants'))];
  // Admin foundation first, then V3, then every other non-safety sandbox migration in name order
  // (admin operations etc.), then the safety files (they write the V3 category when growth exists).
  const isSafety = (f) => f.includes('_safety_');
  const [foundation, ...others] = migrations.filter((f) => !isSafety(f));
  const safetyFiles = migrations.filter(isSafety);
  await client.query(read(sandbox, 'migrations', foundation));
  for (const file of v3Files) await client.query(read(v3Dir, file));
  for (const file of others) await client.query(read(sandbox, 'migrations', file));
  // Snapshot after all other sandbox work (V3 004 and admin migrations replace functions on purpose),
  // so this proves the safety files themselves change nothing that already exists.
  const before = await snapshotLive(client);
  const callDefs = await callDefinitions(client);
  for (const file of safetyFiles) await client.query(read(sandbox, 'migrations', file));
  console.log(`PASS migrations applied: ${[foundation, ...v3Files, ...others, ...safetyFiles].join(', ')}`);
  const checks = await runSafetyTests(client, { before, snapshotLive, callDefs, callDefinitions, withGrowth: v3Files.length > 0 });
  console.log(`TOTAL ${checks} safety checks passed`);
} catch (error) {
  console.error(JSON.stringify({ message: error.message, position: error.position, detail: error.detail, context: error.where, stack: error.stack?.split('\n').slice(0, 4) }));
  process.exitCode = 1;
} finally {
  if (client) await client.end();
  if (started) await cluster.stop();
  fs.rmSync(workDir, { recursive: true, force: true });
}

// Definition of every live public table, policy, trigger and pre-existing public function.
// Used to prove the safety migration is additive only.
async function snapshotLive(c) {
  const { rows } = await c.query(`
    select 'col:' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable as k
      from information_schema.columns where table_schema in ('public', 'support_private')
    union all select 'pol:' || tablename || '.' || policyname || ':' || coalesce(qual, '') || coalesce(with_check, '') from pg_policies
    union all select 'trg:' || tgrelid::regclass || '.' || tgname from pg_trigger where not tgisinternal
    union all select 'fn:' || p.oid::regprocedure || ':' || md5(pg_get_functiondef(p.oid))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'support_private') and p.proname not like 'safety\\_%' and p.proname not like 'admin\\_safety\\_%'
        and p.proname not in ('cash_start_call', 'cash_incoming') -- checked separately: one added condition each
    union all select 'acl:' || c.oid::regclass || ':' || coalesce(c.relacl::text, '')
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'
    order by 1`);
  return rows.map((r) => r.k);
}

async function callDefinitions(c) {
  const { rows } = await c.query(`select p.proname, pg_get_functiondef(p.oid) d from pg_proc p
    where p.oid in ('public.cash_start_call(text,integer)'::regprocedure, 'public.cash_incoming()'::regprocedure)`);
  return Object.fromEntries(rows.map((r) => [r.proname, r.d]));
}
