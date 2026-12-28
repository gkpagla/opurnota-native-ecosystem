-- Rollback of 61. Agora rows already added by "activate" stay (harmless; newest row stays the active account).
drop function if exists public.admin_agora_accounts();
drop function if exists public.admin_agora_activate(text);
drop function if exists public.admin_agora_set_label(text, text);
drop table if exists support_private.agora_labels;
