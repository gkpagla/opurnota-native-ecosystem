-- Read-only summary printed after every staging update.
SELECT 'applied files' AS item, count(*)::text AS value FROM staging_meta.applied
UNION ALL SELECT 'public tables', count(*)::text FROM pg_tables WHERE schemaname = 'public'
UNION ALL SELECT 'schemas', string_agg(nspname, ', ' ORDER BY nspname) FROM pg_namespace
  WHERE nspname IN ('public','support_private','admin_core','growth','booking','safety','staging_meta')
UNION ALL SELECT 'money flags ON (must be 0)', count(*)::text FROM growth.feature_flags WHERE locked_off AND enabled
UNION ALL SELECT 'auth users', count(*)::text FROM auth.users;
