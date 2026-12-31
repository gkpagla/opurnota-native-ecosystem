-- Rollback of 100_block_notice.sql. Notices already sent stay in the chats (they are normal messages).
drop trigger if exists block_notice on safety.user_blocks;
drop trigger if exists block_notice on chat.message_blocks;
drop function if exists safety.tg_block_notice();
drop function if exists safety.send_block_notice(uuid, uuid, text, text);
drop function if exists safety.block_what(boolean, boolean, boolean);
drop function if exists safety.block_state(uuid, uuid);
drop function if exists public.safety_block_with_reason(uuid, boolean, boolean, boolean, text, text);
-- Put the old admin list back (without reasons).
create or replace function public.admin_user_blocks_checked(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.manage');
  return coalesce((
    select jsonb_agg(x order by x->>'created_at' desc) from (
      select jsonb_build_object('kind','call','blocker_id',b.blocker_id,'blocked_id',b.blocked_id,
        'blocker_name',coalesce(pa.nickname,''),'blocked_name',coalesce(pb.nickname,''),
        'audio',b.audio,'video',b.video,'created_at',b.created_at) x
      from safety.user_blocks b join public.profiles pa on pa.id=b.blocker_id join public.profiles pb on pb.id=b.blocked_id
      where p_user in (b.blocker_id,b.blocked_id) and (b.audio or b.video)
      union all
      select jsonb_build_object('kind','chat','blocker_id',m.blocker_id,'blocked_id',m.blocked_id,
        'blocker_name',coalesce(pa.nickname,''),'blocked_name',coalesce(pb.nickname,''),
        'audio',false,'video',false,'created_at',m.created_at)
      from chat.message_blocks m join public.profiles pa on pa.id=m.blocker_id join public.profiles pb on pb.id=m.blocked_id
      where p_user in (m.blocker_id,m.blocked_id)
    ) t), '[]'::jsonb);
end $$;
-- Hand-written reasons are kept for admin; drop them only if GK wants them gone:
-- drop table safety.block_notices; drop table safety.block_reasons;
