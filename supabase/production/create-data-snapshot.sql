-- GK-approved same-database recovery snapshot, NOT an off-site backup.
-- Execute once on LIVE vjtiidrjhlscirhwcufa. Existing snapshot = stop, never overwrite.
-- No source rows or credentials are returned. No source data is changed.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL row_security = off;

CREATE SCHEMA backup_20261216;
REVOKE ALL ON SCHEMA backup_20261216 FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA backup_20261216 REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA backup_20261216 REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE backup_20261216.manifest (
  source_schema text NOT NULL,
  source_table text NOT NULL,
  snapshot_table text UNIQUE NOT NULL,
  row_count bigint NOT NULL,
  data_digest text NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  PRIMARY KEY (source_schema, source_table)
);

-- Metadata remains inside the private recovery schema, not exported to a PR/log.
CREATE TABLE backup_20261216.original_schemas AS
SELECT oid AS object_oid, nspname AS schema_name FROM pg_namespace;

CREATE TABLE backup_20261216.original_relations AS
SELECT c.oid AS object_oid, n.nspname AS schema_name, c.relname AS object_name
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('public', 'support_private', 'auth');

CREATE TABLE backup_20261216.original_functions AS
SELECT p.oid AS object_oid, n.nspname AS schema_name, p.proname AS function_name,
       pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       pg_get_functiondef(p.oid) AS definition,
       md5(pg_get_functiondef(p.oid)) AS definition_digest,
       pg_get_userbyid(p.proowner)::text AS owner_name,
       coalesce(p.proacl, acldefault('f', p.proowner)) AS privileges
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'support_private') AND p.prokind = 'f';

CREATE TABLE backup_20261216.original_triggers AS
SELECT t.oid AS object_oid, n.nspname AS schema_name, c.relname AS table_name,
       t.tgname AS trigger_name, pg_get_triggerdef(t.oid) AS definition, t.tgenabled
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname IN ('public', 'support_private', 'auth');

DO $snapshot$
DECLARE r record; dst text; src_count bigint; dst_count bigint; src_digest text; dst_digest text;
BEGIN
  FOR r IN
    SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND
      (n.nspname IN ('public', 'support_private') OR
       (n.nspname = 'auth' AND c.relname IN ('users', 'identities')))
    ORDER BY n.nspname, c.relname
  LOOP
    dst := r.nspname || '__' || r.relname;
    IF octet_length(dst) > 63 THEN RAISE EXCEPTION 'Snapshot identifier too long'; END IF;
    EXECUTE format('CREATE TABLE backup_20261216.%I AS SELECT * FROM %I.%I', dst, r.nspname, r.relname);
    EXECUTE format('REVOKE ALL ON backup_20261216.%I FROM PUBLIC, anon, authenticated, service_role', dst);
    EXECUTE format('ALTER TABLE backup_20261216.%I ENABLE ROW LEVEL SECURITY', dst);
    EXECUTE format('SELECT count(*), md5(coalesce(string_agg(h, '''' ORDER BY h), '''')) FROM (SELECT md5(to_jsonb(t)::text) AS h FROM %I.%I t) q', r.nspname, r.relname)
      INTO src_count, src_digest;
    EXECUTE format('SELECT count(*), md5(coalesce(string_agg(h, '''' ORDER BY h), '''')) FROM (SELECT md5(to_jsonb(t)::text) AS h FROM backup_20261216.%I t) q', dst)
      INTO dst_count, dst_digest;
    IF src_count <> dst_count OR src_digest <> dst_digest THEN
      RAISE EXCEPTION 'Snapshot verification failed for %.%', r.nspname, r.relname;
    END IF;
    INSERT INTO backup_20261216.manifest VALUES (r.nspname, r.relname, dst, src_count, src_digest, transaction_timestamp());
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM backup_20261216.manifest WHERE source_schema = 'public' AND source_table = 'cash_wallets')
     OR NOT EXISTS (SELECT 1 FROM backup_20261216.manifest WHERE source_schema = 'public' AND source_table = 'profiles') THEN
    RAISE EXCEPTION 'Required live source tables missing';
  END IF;
END;
$snapshot$;

REVOKE ALL ON ALL TABLES IN SCHEMA backup_20261216 FROM PUBLIC, anon, authenticated, service_role;
DO $protect$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'backup_20261216' LOOP
    EXECUTE format('ALTER TABLE backup_20261216.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END;
$protect$;
COMMIT;
