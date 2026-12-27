-- 55: GK 2026-12-27: refer bonus goes straight into the main wallet and needs no withdrawal request.
-- Removes the Guest-only refer withdrawal function (users can no longer call it). Bonuses are unchanged.
-- Rollback: re-create public.refer_withdraw from live-sql/54_refer_system.sql.
drop function if exists public.refer_withdraw(uuid, bigint, text, text);
