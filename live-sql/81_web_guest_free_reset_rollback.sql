-- Rollback for 81: removes the reset function only (data already reset stays reset).
drop function if exists public.admin_web_guest_free_reset(uuid);
