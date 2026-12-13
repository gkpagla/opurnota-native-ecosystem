// Loads the live schema reference, applies the V3 sandbox migration on top, then runs
// (1) the unchanged live parity + security suites and (2) the V3 growth tests.
// Synthetic local database only. No production connection string is accepted.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { runParityTests } from '../current-live-parity/tests.mjs';
import { runSecurityAndPaymentTests } from '../current-live-parity/security-tests.mjs';
import { runV3GrowthTests } from './tests.mjs';
import { runV3MoneyTests } from './money-tests.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const parity = path.join(root, '..', 'current-live-parity');
const migrations = path.join(root, '..', '..', 'supabase', 'sandbox', 'v3');
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const databaseDir = path.join(root, '.local-data');
const socketDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opurnota-v3-pg-'));
fs.chmodSync(socketDir, 0o777); // lets the postgres user create its socket when the runner is root
const cluster = new EmbeddedPostgres({
  databaseDir, user: 'postgres',
  password: 'synthetic-local-v3-only', port: 55440,
  persistent: true, autoRehydrateSymlinks: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', `unix_socket_directories=${socketDir}`],
  onLog() {}, onError(e) { if (process.env.PG_DEBUG) console.error(String(e)); },
});
let client; let database; let started = false; let created = false;
try {
  if (!fs.existsSync(path.join(databaseDir, 'PG_VERSION'))) await cluster.initialise();
  await cluster.start(); started = true;
  database = `v3_${Date.now()}`;
  await cluster.createDatabase(database); created = true;
  client = cluster.getPgClient(database);
  await client.connect();
  await client.query(`
    DO $$ BEGIN
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
    END $$;
    CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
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
  // Admin RBAC migrations first (V3 audit writes through admin_core.write_audit and V3 admin RPCs
  // check admin_core.require(permission) when present).
  const adminDir = path.join(root, '..', '..', 'supabase', 'sandbox', 'migrations');
  const adminFiles = fs.existsSync(adminDir)
    ? fs.readdirSync(adminDir).filter(f => /^\d+_admin_(foundation|rewards_permissions)\.sql$/.test(f)).sort() : [];
  for (const file of adminFiles) await client.query(fs.readFileSync(path.join(adminDir, file), 'utf8'));
  // Apply every sandbox migration in order; grants file last so it covers all v3_* RPCs.
  const files = fs.readdirSync(migrations).filter(f => f.endsWith('.sql') && f !== '002_growth_grants.sql').sort();
  for (const file of files) await client.query(read(migrations, file));
  await client.query(read(migrations, '002_growth_grants.sql'));
  console.log(`PASS live schema reference loaded and V3 sandbox migrations applied on top: ${files.join(', ')}`);
  const foundation = await runParityTests(client, () => cluster.getPgClient(database));
  await client.query(read(parity, 'view-options.sql'));
  await client.query(read(parity, 'security.sql'));
  await client.query(read(migrations, '002_growth_grants.sql'));
  const security = await runSecurityAndPaymentTests(client, () => cluster.getPgClient(database));
  console.log(`PASS ${foundation + security} unchanged live parity and security checks with V3 migration present`);
  const v3 = await runV3GrowthTests(client, () => cluster.getPgClient(database));
  const money = await runV3MoneyTests(client, () => cluster.getPgClient(database));
  console.log(`TOTAL ${foundation + security + v3 + money} checks passed`);
} catch (error) {
  console.error(JSON.stringify({ message: error?.message ?? String(error), position: error?.position, detail: error?.detail, context: error?.where, stack: error?.stack?.split('\n').slice(0, 4) }));
  process.exitCode = 1;
} finally {
  if (client) await client.end();
  if (created) await cluster.dropDatabase(database);
  if (started) await cluster.stop();
  fs.rmdirSync(socketDir);
}
