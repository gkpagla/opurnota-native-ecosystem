-- 91: no message length limit for the admin in the support chat (admin to Guest/Listener). A user's own messages keep the 1000 limit.
-- The check applies when the sender is the user; admin and system messages (sender is not the user) have no upper limit.
-- Rollback: 91_support_admin_no_limit_rollback.sql
begin;

alter table public.support_messages drop constraint support_messages_body_check;
alter table public.support_messages add constraint support_messages_body_check check (
  length(btrim(body)) >= 1 and (length(btrim(body)) <= 1000 or (sender_id is not null and sender_id <> user_id))
);

create or replace function public.send_support_message(p_user_id uuid, p_body text, p_kind text default 'message'::text)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  actor uuid := auth.uid();
  message_body text := btrim(p_body);
begin
  if actor is null or (actor <> p_user_id and not (public.admin_can('support.manage') and public.admin_menu_edit('support'))) then
    raise exception 'Support access required' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('message','report','withdrawal') or
     message_body is null or length(message_body) < 1 or (actor = p_user_id and length(message_body) > 1000) then
    raise exception 'Invalid support message';
  end if;

  insert into public.support_threads (user_id, nickname)
    select id, nickname from public.profiles where id = p_user_id and role in ('a','b')
    on conflict (user_id) do nothing;
  perform 1 from public.support_threads where user_id = p_user_id for update;
  if not found then raise exception 'User not found'; end if;
  if actor = p_user_id and support_private.is_blocked(actor) then
    raise exception 'Account blocked' using errcode = '42501';
  end if;
  perform support_private.post(p_user_id, actor, p_kind, message_body);
end;
$function$;
revoke all on function public.send_support_message(uuid, text, text) from public, anon;
grant execute on function public.send_support_message(uuid, text, text) to authenticated;
commit;
