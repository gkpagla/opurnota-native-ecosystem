-- Opurnota V3: one audit log for admin and growth actions.
-- When the admin foundation (supabase/sandbox/migrations/20261214000000_admin_foundation.sql) is present,
-- every growth RPC writes through admin_core.write_audit (target_type 'growth'). Without it, the
-- growth.audit_log fallback keeps working. SANDBOX ONLY until the owner approves.

BEGIN;

CREATE OR REPLACE FUNCTION growth.audit(p_actor uuid, p_action text, p_target text, p_reason text, p_details jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE d jsonb := COALESCE(p_details, '{}'::jsonb);
BEGIN
  IF to_regprocedure('admin_core.write_audit(uuid,text,text,text,text,jsonb,jsonb,text)') IS NOT NULL THEN
    EXECUTE 'SELECT admin_core.write_audit($1,$2,$3,$4,$5,$6,$7,$8)'
      USING p_actor, p_action, 'growth', p_target, left(p_reason, 500),
            CASE WHEN d ? 'from' THEN d->'from' END,
            CASE WHEN d ? 'to' THEN d->'to' ELSE d END,
            'rpc';
  ELSE
    INSERT INTO growth.audit_log(actor_id, action, target, reason, details) VALUES (p_actor, p_action, p_target, p_reason, d);
  END IF;
END $$;

COMMIT;
