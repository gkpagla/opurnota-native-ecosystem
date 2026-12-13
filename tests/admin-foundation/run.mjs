// Loads the live schema reference from ../current-live-parity into a throwaway local PostgreSQL,
// applies the sandbox admin foundation migration on top, and checks it. No production connection.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { runAdminFoundationTests, runFinanceGrowthTests, runFinanceTests, runGrowthIntegrationTests, runOperationsTests } from './tests.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const parity = path.join(root, '..', 'current-live-parity');
const migrationsDir = path.join(root, '..', '..', 'supabase', 'sandbox', 'migrations');
// V3 growth schema (PR 8). Loaded when present so both merge orders are checked.
const v3Dir = process.env.V3_SQL_DIR ?? path.join(root, '..', '..', 'supabase', 'sandbox', 'v3');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opurnota-admin-pg-'));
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
  password: 'synthetic-local-admin-only', port: 55441,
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
  await cluster.createDatabase('admin_foundation');
  client = cluster.getPgClient('admin_foundation');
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
  const schema = fs.readFileSync(path.join(parity, 'production-schema-reference.sql'), 'utf8')
    .replace(/(^[ \t]*\$function\$)[ \t]*$/gm, '$1;');
  await client.query(schema);
  await client.query(fs.readFileSync(path.join(parity, 'identities.sql'), 'utf8'));
  await client.query(fs.readFileSync(path.join(parity, 'view-options.sql'), 'utf8'));
  await client.query(fs.readFileSync(path.join(parity, 'security.sql'), 'utf8'));
  await client.query('SET check_function_bodies=on');
  // Schema files in name order, grant files (re-runnable) last, as the V3 thread documents.
  const v3Sql = fs.existsSync(v3Dir) ? fs.readdirSync(v3Dir).filter((f) => f.endsWith('.sql')).sort() : [];
  const v3Files = [...v3Sql.filter((f) => !f.includes('grants')), ...v3Sql.filter((f) => f.includes('grants'))];
  const migrations = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of migrations) await client.query(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  console.log(`PASS live schema reference + admin migrations loaded (${migrations.join(', ')})`);
  let checks = await runAdminFoundationTests(client, { withGrowth: false });
  checks += await runOperationsTests(client);
  checks += await runFinanceTests(client);
  if (v3Files.length > 0) {
    // V3 merged after the admin foundation: the read model must pick it up without changes.
    for (const file of v3Files) await client.query(fs.readFileSync(path.join(v3Dir, file), 'utf8'));
    console.log(`PASS V3 growth migration loaded (${v3Files.join(', ')})`);
    checks += await runGrowthIntegrationTests(client);
    checks += await runFinanceGrowthTests(client);
  } else {
    console.log('SKIP V3 growth integration (supabase/sandbox/v3 not in this branch)');
  }
  console.log(`TOTAL ${checks} admin foundation checks passed`);
} catch (error) {
  console.error(JSON.stringify({ message: error.message, position: error.position, detail: error.detail, context: error.where, stack: error.stack?.split('\n').slice(0, 3) }));
  process.exitCode = 1;
} finally {
  if (client) await client.end();
  if (started) await cluster.stop();
  fs.rmSync(workDir, { recursive: true, force: true });
}
