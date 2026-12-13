// Loads the live schema reference into a throwaway local PostgreSQL, applies the sandbox admin
// foundation and V3 growth schema, then the account guard migration, and checks it.
// Synthetic local database only. No production connection string is accepted.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { runAccountGuardTests } from './tests.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const parity = path.join(root, '..', 'current-live-parity');
const sandbox = path.join(root, '..', '..', 'supabase', 'sandbox');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const MIGRATION = '20261216000000_account_guard.sql';
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opurnota-guard-pg-'));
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
  password: 'synthetic-local-guard-only', port: 55443,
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
  await cluster.createDatabase('guard');
  client = cluster.getPgClient('guard');
  await client.connect();
  await client.query(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text UNIQUE, phone text, banned_until timestamptz, deleted_at timestamptz, raw_user_meta_data jsonb DEFAULT '{}', raw_app_meta_data jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role' $$;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
    -- Minimal stand-in for Supabase Vault (vault.create_secret / update_secret / decrypted_secrets).
    CREATE SCHEMA vault;
    CREATE TABLE vault.secrets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE, description text, secret text NOT NULL);
    CREATE FUNCTION vault.create_secret(new_secret text, new_name text DEFAULT NULL, new_description text DEFAULT '') RETURNS uuid
      LANGUAGE sql AS $$ INSERT INTO vault.secrets(name, description, secret) VALUES (new_name, new_description, encode(convert_to(new_secret, 'UTF8'), 'base64')) RETURNING id $$;
    CREATE FUNCTION vault.update_secret(secret_id uuid, new_secret text DEFAULT NULL, new_name text DEFAULT NULL, new_description text DEFAULT NULL) RETURNS void
      LANGUAGE sql AS $$ UPDATE vault.secrets SET secret = encode(convert_to(new_secret, 'UTF8'), 'base64') WHERE id = secret_id $$;
    CREATE VIEW vault.decrypted_secrets AS SELECT id, name, convert_from(decode(secret, 'base64'), 'UTF8') AS decrypted_secret FROM vault.secrets;
    REVOKE ALL ON SCHEMA vault FROM PUBLIC;
    SET check_function_bodies=off;
  `);
  await client.query(read(parity, 'production-schema-reference.sql').replace(/(^[ \t]*\$function\$)[ \t]*$/gm, '$1;'));
  await client.query(read(parity, 'identities.sql'));
  await client.query(read(parity, 'view-options.sql'));
  await client.query(read(parity, 'security.sql'));
  await client.query('SET check_function_bodies=on');
  // Live signup trigger, exactly as the live migration creates it.
  await client.query(`CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user()`);
  // An existing live Bangladesh account created before the migration (backfill check).
  await client.query(`INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
    ('00000000-0000-4000-8000-000000000001','01811111111@kothabolar.app','{"phone":"01811111111","role":"a","nickname":"Old"}')`);

  const migrations = fs.readdirSync(path.join(sandbox, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  const v3Dir = path.join(sandbox, 'v3');
  const v3Sql = fs.readdirSync(v3Dir).filter((f) => f.endsWith('.sql')).sort();
  const v3Files = [...v3Sql.filter((f) => !f.includes('grants')), ...v3Sql.filter((f) => f.includes('grants'))];
  const [foundation, ...rest] = migrations;
  await client.query(read(sandbox, 'migrations', foundation));
  for (const file of v3Files) await client.query(read(v3Dir, file));
  for (const file of rest.filter((f) => f !== MIGRATION)) await client.query(read(sandbox, 'migrations', file));
  const before = await snapshotLive(client);
  await client.query(read(sandbox, 'migrations', MIGRATION));
  console.log(`PASS migrations applied: ${[foundation, ...v3Files, ...rest].join(', ')}`);
  const checks = await runAccountGuardTests(client, { before, after: await snapshotLive(client) });
  console.log(`TOTAL ${checks} account guard checks passed`);
} catch (error) {
  console.error(error); console.error(JSON.stringify({ message: error?.message, position: error.position, detail: error.detail, context: error.where, stack: error.stack?.split('\n').slice(0, 4) }));
  process.exitCode = 1;
} finally {
  if (client) await client.end();
  if (started) await cluster.stop();
  fs.rmSync(workDir, { recursive: true, force: true });
}

// Every live public table column, policy, trigger, function and table ACL (auth.users triggers too).
async function snapshotLive(c) {
  const { rows } = await c.query(`
    select 'col:' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable as k
      from information_schema.columns where table_schema in ('public', 'support_private', 'auth')
    union all select 'pol:' || tablename || '.' || policyname || ':' || coalesce(qual, '') || coalesce(with_check, '') from pg_policies
    union all select 'trg:' || tgrelid::regclass || '.' || tgname from pg_trigger where not tgisinternal
    union all select 'fn:' || p.oid::regprocedure || ':' || md5(pg_get_functiondef(p.oid))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'support_private')
    union all select 'acl:' || c.oid::regclass || ':' || coalesce(c.relacl::text, '')
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'
    order by 1`);
  return rows.map((r) => r.k);
}
