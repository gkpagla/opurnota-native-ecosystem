-- Inbox wording now names the report category and the other person. Replaces 41/42 functions.
-- Report page "Action taken": one call does the action, tells both people in their inbox, and marks the report actioned.
-- p_action: 'chat_suspend' (7 days), 'ban' (full account closed), 'separate' (no calls/messages between the two).
-- Rollback: drop function public.admin_report_action(uuid, text, text, uuid);
create or replace function public.admin_report_action(p_report uuid, p_action text, p_reason text, p_target uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := nullif(btrim(p_reason), '');
  rep public.reports%rowtype;
  a uuid; b uuid; r record; n int := 0;
  to_target text; to_other text; tgt uuid; oth uuid; cat text; tname text; oname text; sep_t text; sep_o text;
begin
  if why is null or char_length(why) < 5 or char_length(why) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  if p_action not in ('chat_suspend', 'ban', 'separate') then raise exception 'Unknown action' using errcode = '22023'; end if;
  select * into rep from public.reports where id = p_report;
  if not found then raise exception 'Report not found' using errcode = '22023'; end if;

  tgt := coalesce(p_target, rep.reported_id);
  if tgt not in (rep.reporter_id, rep.reported_id) then raise exception 'Target must be in the report' using errcode = '22023'; end if;
  oth := case when tgt = rep.reported_id then rep.reporter_id else rep.reported_id end;
  select nickname into tname from public.profiles where id = tgt;
  select nickname into oname from public.profiles where id = oth;
  cat := coalesce((select case x when 'sexual_content' then 'যৌন / অশ্লীল আচরণ' when 'harassment' then 'হয়রানি / গালাগালি' when 'blackmail' then 'ব্ল্যাকমেইল / হুমকি' when 'fraud' then 'প্রতারণা' when 'unauthorized_recording' then 'অনুমতি ছাড়া রেকর্ডিং' when 'illegal_activity' then 'বেআইনি কাজ' when 'contact_sharing' then 'নম্বর / বাইরের অ্যাপ চাওয়া' else 'অন্য কারণ' end
    from (select (select d.category from safety.report_details d where d.report_id = p_report) as x) q), 'অন্য কারণ');
  if p_action = 'chat_suspend' then
    insert into chat.suspensions(user_id, starts_at, ends_at, reason, created_by)
      values (tgt, chat_private.now(), chat_private.now() + interval '7 days', why, actor);
    to_target := '“' || cat || '” রিপোর্টের কারণে আপনার চ্যাট ৭ দিনের জন্য স্থগিত করা হলো।';
    to_other  := 'আপনার রিপোর্টের ভিত্তিতে ' || coalesce(tname, 'অপর ব্যবহারকারী') || '-এর বিরুদ্ধে ব্যবস্থা নেওয়া হয়েছে।';
  elsif p_action = 'ban' then
    perform public.admin_set_suspended_checked(tgt, true, why);
    to_target := '“' || cat || '” রিপোর্টের কারণে আপনার অ্যাকাউন্ট বন্ধ করা হলো।';
    to_other  := 'আপনার রিপোর্টের ভিত্তিতে ' || coalesce(tname, 'অপর ব্যবহারকারী') || '-এর বিরুদ্ধে ব্যবস্থা নেওয়া হয়েছে।';
  else
    a := least(rep.reporter_id, rep.reported_id); b := greatest(rep.reporter_id, rep.reported_id);
    if not exists (select 1 from safety.admin_separations where user_a = a and user_b = b and lifted_at is null) then
      insert into safety.admin_separations(user_a, user_b, reason, created_by) values (a, b, why, actor);
      for r in select * from booking.bookings
               where status = 'confirmed' and ends_at > booking_private.now()
                 and ((guest_id = a and listener_id = b) or (guest_id = b and listener_id = a)) for update loop
        perform booking_private.post(r.guest_id, 'refund', r.reserved_paisa, r.id, 'cancel_refund', 'বুকিং বাতিল (অ্যাডমিন): পুরো টাকা ফেরত', r.id);
        update booking.bookings set status = 'cancelled', ended_at = booking_private.now() where id = r.id;
        n := n + 1;
      end loop;
    end if;
    to_target := '“' || cat || '” রিপোর্টের কারণে ' || coalesce(oname, 'অপর ব্যবহারকারী') || '-এর সাথে আপনার কল ও মেসেজ বন্ধ করা হলো।';
    to_other  := '“' || cat || '” রিপোর্টের কারণে ' || coalesce(tname, 'অপর ব্যবহারকারী') || '-এর সাথে আপনার কল ও মেসেজ বন্ধ করা হলো।';
  end if;

  perform support_private.post(tgt, null, 'message', to_target);
  perform support_private.post(oth, null, 'message', to_other);

  insert into safety.report_reviews(report_id, status, note, reviewed_by) values (p_report, 'actioned', why, actor)
  on conflict (report_id) do update set status = 'actioned', note = excluded.note, reviewed_by = excluded.reviewed_by, reviewed_at = now();
  perform admin_core.write_audit(actor, 'safety.report_action', 'report', p_report::text, why,
    null, jsonb_build_object('action', p_action, 'cancelledBookings', n), 'rpc');
  return jsonb_build_object('ok', true, 'cancelled_bookings', n);
end $$;
revoke all on function public.admin_report_action(uuid, text, text, uuid) from public, anon;
grant execute on function public.admin_report_action(uuid, text, text, uuid) to authenticated;

-- Chat report tab "Action taken": one call does the action, tells both people in their inbox, and marks the report actioned.
-- p_action: 'chat_suspend' (7 days), 'ban' (full account closed), 'separate' (no calls/messages between the two).
-- Rollback: drop function public.admin_chat_report_action(uuid, text, text, uuid);
create or replace function public.admin_chat_report_action(p_report uuid, p_action text, p_reason text, p_target uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := nullif(btrim(p_reason), '');
  rep chat.reports%rowtype;
  a uuid; b uuid; r record; n int := 0;
  to_target text; to_other text; tgt uuid; oth uuid; cat text; tname text; oname text; sep_t text; sep_o text;
begin
  if why is null or char_length(why) < 5 or char_length(why) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  if p_action not in ('chat_suspend', 'ban', 'separate') then raise exception 'Unknown action' using errcode = '22023'; end if;
  select * into rep from chat.reports where id = p_report;
  if not found then raise exception 'Report not found' using errcode = '22023'; end if;

  tgt := coalesce(p_target, rep.reported_id);
  if tgt not in (rep.reporter_id, rep.reported_id) then raise exception 'Target must be in the report' using errcode = '22023'; end if;
  oth := case when tgt = rep.reported_id then rep.reporter_id else rep.reported_id end;
  select nickname into tname from public.profiles where id = tgt;
  select nickname into oname from public.profiles where id = oth;
  cat := coalesce((select case x when 'sexual_content' then 'যৌন / অশ্লীল আচরণ' when 'harassment' then 'হয়রানি / গালাগালি' when 'blackmail' then 'ব্ল্যাকমেইল / হুমকি' when 'fraud' then 'প্রতারণা' when 'unauthorized_recording' then 'অনুমতি ছাড়া রেকর্ডিং' when 'illegal_activity' then 'বেআইনি কাজ' when 'contact_sharing' then 'নম্বর / বাইরের অ্যাপ চাওয়া' else 'অন্য কারণ' end
    from (select rep.category as x) q), 'অন্য কারণ');
  if p_action = 'chat_suspend' then
    insert into chat.suspensions(user_id, starts_at, ends_at, reason, created_by)
      values (tgt, chat_private.now(), chat_private.now() + interval '7 days', why, actor);
    to_target := '“' || cat || '” রিপোর্টের কারণে আপনার চ্যাট ৭ দিনের জন্য স্থগিত করা হলো।';
    to_other  := 'আপনার রিপোর্টের ভিত্তিতে ' || coalesce(tname, 'অপর ব্যবহারকারী') || '-এর বিরুদ্ধে ব্যবস্থা নেওয়া হয়েছে।';
  elsif p_action = 'ban' then
    perform public.admin_set_suspended_checked(tgt, true, why);
    to_target := '“' || cat || '” রিপোর্টের কারণে আপনার অ্যাকাউন্ট বন্ধ করা হলো।';
    to_other  := 'আপনার রিপোর্টের ভিত্তিতে ' || coalesce(tname, 'অপর ব্যবহারকারী') || '-এর বিরুদ্ধে ব্যবস্থা নেওয়া হয়েছে।';
  else
    a := least(rep.reporter_id, rep.reported_id); b := greatest(rep.reporter_id, rep.reported_id);
    if not exists (select 1 from safety.admin_separations where user_a = a and user_b = b and lifted_at is null) then
      insert into safety.admin_separations(user_a, user_b, reason, created_by) values (a, b, why, actor);
      for r in select * from booking.bookings
               where status = 'confirmed' and ends_at > booking_private.now()
                 and ((guest_id = a and listener_id = b) or (guest_id = b and listener_id = a)) for update loop
        perform booking_private.post(r.guest_id, 'refund', r.reserved_paisa, r.id, 'cancel_refund', 'বুকিং বাতিল (অ্যাডমিন): পুরো টাকা ফেরত', r.id);
        update booking.bookings set status = 'cancelled', ended_at = booking_private.now() where id = r.id;
        n := n + 1;
      end loop;
    end if;
    to_target := '“' || cat || '” রিপোর্টের কারণে ' || coalesce(oname, 'অপর ব্যবহারকারী') || '-এর সাথে আপনার কল ও মেসেজ বন্ধ করা হলো।';
    to_other  := '“' || cat || '” রিপোর্টের কারণে ' || coalesce(tname, 'অপর ব্যবহারকারী') || '-এর সাথে আপনার কল ও মেসেজ বন্ধ করা হলো।';
  end if;

  perform support_private.post(tgt, null, 'message', to_target);
  perform support_private.post(oth, null, 'message', to_other);

  update chat.reports set status = 'actioned', review_note = why, reviewed_by = actor, reviewed_at = now() where id = p_report;
  perform admin_core.write_audit(actor, 'chat.report_action', 'chat_report', p_report::text, why,
    null, jsonb_build_object('action', p_action, 'cancelledBookings', n), 'rpc');
  return jsonb_build_object('ok', true, 'cancelled_bookings', n);
end $$;
revoke all on function public.admin_chat_report_action(uuid, text, text, uuid) from public, anon;
grant execute on function public.admin_chat_report_action(uuid, text, text, uuid) to authenticated;
