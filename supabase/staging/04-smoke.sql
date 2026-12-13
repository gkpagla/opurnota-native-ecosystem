-- Read-only summary printed after every staging update.
SELECT 'applied files' AS item, count(*)::text AS value FROM staging_meta.applied
UNION ALL SELECT 'public tables', count(*)::text FROM pg_tables WHERE schemaname = 'public'
UNION ALL SELECT 'schemas', string_agg(nspname, ', ' ORDER BY nspname) FROM pg_namespace
  WHERE nspname IN ('public','support_private','admin_core','growth','booking','safety','staging_meta')
UNION ALL SELECT 'money flags ON (must be 0)', count(*)::text FROM growth.feature_flags WHERE locked_off AND enabled
UNION ALL SELECT 'auth users', count(*)::text FROM auth.users;
-- The blocked-pair check (safety) must survive V3 004 replacing the instant-session functions.
DO $$
BEGIN
  IF to_regnamespace('safety') IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('cash_start_call', 'cash_incoming')
      AND prosrc !~ 'is_blocked_pair') THEN
    RAISE EXCEPTION 'blocked-pair check missing from cash_start_call/cash_incoming: wrong apply order';
  END IF;
END $$;
