-- Live message: inbox text to users who are live right now (same definition as admin_live_monitoring).
-- Sends to whoever is live at the moment of sending; p_expected is ignored. p_group: 'a' = live Guests, 'b' = live Listeners, 'all' = both. p_id null = only count.
alter table support_private.group_messages drop constraint if exists group_messages_audience_check;
alter table support_private.group_messages add constraint group_messages_audience_check
  check (audience in ('a','b','live_a','live_b','live_all'));

create or replace function public.admin_live_message_checked(p_group text, p_id uuid, p_body text, p_expected integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('notices.manage');
  body text := btrim(p_body);
  aud text := 'live_' || p_group;
  recipients uuid[];
  recipient uuid;
  prior support_private.group_messages%rowtype;
begin
  if p_group is null or p_group not in ('a','b','all') then raise exception 'Invalid group' using errcode = '22023'; end if;
  select array(
    select p.id from public.profiles p
    left join public.presence s on s.user_id = p.id
    where ((p.role = 'a' and native_push.presence_online(p.id))
        or (p.role = 'b' and s.is_online and support_private.presence_reachable(p.id, s.last_seen)))
      and (p_group = 'all' or p.role = p_group)
      and not support_private.is_blocked(p.id)
    order by p.id) into recipients;
  if p_id is null then return cardinality(recipients); end if;
  if body is null or char_length(body) not between 1 and 1000 then
    raise exception 'Invalid message' using errcode = '22023';
  end if;
  if cardinality(recipients) < 1 and not exists (select 1 from support_private.group_messages where id = p_id) then
    raise exception 'No live users' using errcode = 'P0001';
  end if;
  insert into support_private.group_messages(id, actor_id, audience, body_hash)
    values (p_id, actor, aud, md5(body)) on conflict (id) do nothing;
  if not found then
    select * into strict prior from support_private.group_messages where id = p_id;
    if prior.actor_id <> actor or prior.audience <> aud or prior.body_hash <> md5(body) then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return prior.recipient_count;
  end if;
  foreach recipient in array recipients loop
    perform support_private.post(recipient, actor, 'message', body, 'group-message:' || p_id::text || ':' || recipient::text);
  end loop;
  update support_private.group_messages set recipient_count = cardinality(recipients) where id = p_id;
  perform admin_core.write_audit(actor, 'notice.live_message', 'group', aud, 'live message',
    null, jsonb_build_object('request_id', p_id, 'recipients', cardinality(recipients), 'chars', char_length(body)), 'rpc');
  return cardinality(recipients);
end;
$$;
revoke all on function public.admin_live_message_checked(text, uuid, text, integer) from public, anon;
grant execute on function public.admin_live_message_checked(text, uuid, text, integer) to authenticated;
