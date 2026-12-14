-- Grants for 001_growth_foundation.sql. Idempotent; safe to re-run after a blanket REVOKE.
-- Client roles reach V3 data only through public.v3_* RPCs. No table or schema grants.
-- SANDBOX ONLY until the owner approves this migration for production.

REVOKE ALL ON SCHEMA growth FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA growth FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA growth FROM PUBLIC, anon, authenticated;

DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname LIKE 'v3\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;

-- Policy pages (008) must load before login: anon may read published / demo policy text only.
DO $$
BEGIN
  IF to_regprocedure('public.v3_public_policy(text)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.v3_public_policy(text) TO anon;
  END IF;
END $$;
