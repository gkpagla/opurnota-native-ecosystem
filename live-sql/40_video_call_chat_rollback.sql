drop function if exists public.call_chat_send(text, uuid, text), public.call_chat_list(text, timestamptz), public.admin_call_chat_history(uuid, timestamptz);
drop function if exists call_chat.peer(text, uuid);
-- Keeps history: drop table call_chat.messages only if GK wants it erased.
