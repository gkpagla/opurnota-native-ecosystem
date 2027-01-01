-- Rollback of 121: normally not needed. The 2-argument call of admin_web_guests and a p_group without "|" behave exactly as before,
-- so just deploy the previous admin page. To remove the helper anyway (only after the previous page is live):
drop function if exists webvisitor.region_ok(jsonb, text);
