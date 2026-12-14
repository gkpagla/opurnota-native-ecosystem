-- First staging build only (runs while baseline/production-schema-reference.sql is not recorded yet).
-- The staging project (pvizxlcggtmvzicrrjev) started as an old empty prototype (profiles, wallets,
-- coin_packages ...), and a first build attempt through the Supabase connector stopped half way.
-- 1. Prototype tables/functions move to schema prototype_archive (kept, not deleted). Their sign-up trigger
--    on auth.users cannot be removed by postgres (not the table owner), so its function becomes a no-op.
-- 2. Anything a half-finished baseline left in public/support_private is removed so the reference loads cleanly.
-- Stops if any of those tables holds rows, or if auth.users has users.
DO $$
DECLARE t text; n bigint; f regprocedure; r record;
BEGIN
  IF current_database() <> 'postgres' THEN RAISE EXCEPTION 'unexpected database'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users) THEN RAISE EXCEPTION 'auth.users is not empty; refusing'; END IF;
  CREATE SCHEMA IF NOT EXISTS prototype_archive;
  REVOKE ALL ON SCHEMA prototype_archive FROM PUBLIC, anon, authenticated;
  -- Prototype objects (only the old prototype had public.coin_packages with is_active and no live tables).
  IF to_regclass('public.coin_packages') IS NOT NULL AND to_regclass('public.cash_wallets') IS NULL THEN
    FOREACH t IN ARRAY ARRAY['profiles','wallets','transactions','coin_packages','call_requests','calls','payout_requests','reports','presence','daily_free_usage'] LOOP
      IF to_regclass('public.' || t) IS NOT NULL THEN
        IF t <> 'coin_packages' THEN
          EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
          IF n > 0 THEN RAISE EXCEPTION 'public.% has % rows; refusing', t, n; END IF;
        END IF;
        EXECUTE format('ALTER TABLE public.%I SET SCHEMA prototype_archive', t);
      END IF;
    END LOOP;
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('handle_new_user', 'consume_daily_free_seconds') LOOP
      EXECUTE format('ALTER FUNCTION %s SET SCHEMA prototype_archive', f);
    END LOOP;
  END IF;
  IF to_regprocedure('prototype_archive.handle_new_user()') IS NOT NULL THEN
    EXECUTE 'CREATE OR REPLACE FUNCTION prototype_archive.handle_new_user() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$';
  END IF;
  -- Leftovers of a half-finished baseline (all empty).
  FOR r IN SELECT c.oid::regclass AS rel FROM pg_class c WHERE c.relnamespace IN ('public'::regnamespace, to_regnamespace('support_private'))
           AND c.relkind IN ('r','p') LOOP
    EXECUTE format('SELECT count(*) FROM %s', r.rel) INTO n;
    IF n > 0 THEN RAISE EXCEPTION '% has % rows; refusing', r.rel, n; END IF;
  END LOOP;
  FOR r IN SELECT c.oid::regclass AS rel FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('v','m') LOOP
    EXECUTE format('DROP VIEW IF EXISTS %s CASCADE', r.rel);
  END LOOP;
  FOR r IN SELECT c.oid::regclass AS rel FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') LOOP
    EXECUTE format('DROP TABLE IF EXISTS %s CASCADE', r.rel);
  END LOOP;
  FOR r IN SELECT c.oid::regclass AS rel FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' LOOP
    EXECUTE format('DROP SEQUENCE IF EXISTS %s CASCADE', r.rel);
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
           AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e') LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', f);
  END LOOP;
  DROP SCHEMA IF EXISTS support_private CASCADE;
END $$;
