-- Read-only metadata inventory. No secret values, user rows, DDL, jobs or HTTP calls.
-- Run only after selecting the intended project; this file is NOT a migration.
BEGIN READ ONLY;

SELECT n.nspname AS schema_name, c.relname AS object_name, c.relkind
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('booking', 'booking_private', 'admin_core', 'growth', 'native_push', 'payout', 'chat')
   OR (n.nspname = 'public' AND (c.relname ILIKE '%book%' OR c.relname ILIKE '%slot%'))
ORDER BY 1, 2;

-- Identity and digest only: bodies may contain sensitive configuration, so never print them.
SELECT n.nspname AS schema_name, p.proname AS function_name,
       pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       md5(pg_get_functiondef(p.oid)) AS definition_digest,
       p.proacl AS grants
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.prokind = 'f' AND n.nspname IN ('public', 'support_private', 'booking', 'booking_private')
ORDER BY 1, 2, 3;

SELECT n.nspname AS schema_name, c.relname AS table_name, t.tgname AS trigger_name,
       t.tgenabled AS enabled, pn.nspname AS function_schema, p.proname AS function_name
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_namespace pn ON pn.oid = p.pronamespace
WHERE NOT t.tgisinternal AND n.nspname IN ('public', 'auth', 'booking')
ORDER BY 1, 2, 3;

ROLLBACK;
