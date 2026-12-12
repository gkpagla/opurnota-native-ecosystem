import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { runParityTests } from './tests.mjs';
import { runSecurityAndPaymentTests } from './security-tests.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const databaseDir = path.join(root, '.local-data');
const socketDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opurnota-pg-'));
const cluster = new EmbeddedPostgres({
  databaseDir, user: 'postgres',
  password: 'synthetic-local-parity-only', port: 55439,
  persistent: true, autoRehydrateSymlinks: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', `unix_socket_directories=${socketDir}`],
  onLog() {}, onError() {},
});
let client;
let database;
let started = false;
let created = false;
try {
  if (!fs.existsSync(path.join(databaseDir, 'PG_VERSION'))) await cluster.initialise();
  await cluster.start();
  started = true;
  database = `parity_${Date.now()}`;
  await cluster.createDatabase(database);
  created = true;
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
  const schema = fs.readFileSync(path.join(root, 'production-schema-reference.sql'), 'utf8')
    .replace(/(^[ \t]*\$function\$)[ \t]*$/gm, '$1;');
  await client.query(schema);
  await client.query(fs.readFileSync(path.join(root, 'identities.sql'), 'utf8'));
  await client.query(fs.readFileSync(path.join(root, 'indexes.sql'), 'utf8'));
  for (const rate of JSON.parse(fs.readFileSync(path.join(root, 'rates.json'), 'utf8'))) {
    await client.query('INSERT INTO public.cash_rates(media,customer_paisa,listener_paisa) VALUES($1,$2,$3)', [rate.media,rate.customer_paisa,rate.listener_paisa]);
  }
  console.log('PASS isolated PostgreSQL 17.12 schema and indexes loaded with configuration fixtures only');
  const foundation = await runParityTests(client, () => cluster.getPgClient(database));
  await client.query(fs.readFileSync(path.join(root, 'view-options.sql'), 'utf8'));
  await client.query(fs.readFileSync(path.join(root, 'security.sql'), 'utf8'));
  const security = await runSecurityAndPaymentTests(client, () => cluster.getPgClient(database));
  console.log(`TOTAL ${foundation + security} checks passed`);
} catch (error) {
  console.error(JSON.stringify({ message: error.message, position: error.position, detail: error.detail, context: error.where }));
  process.exitCode = 1;
} finally {
  if (client) await client.end();
  if (created) await cluster.dropDatabase(database);
  if (started) await cluster.stop();
  fs.rmdirSync(socketDir);
}
