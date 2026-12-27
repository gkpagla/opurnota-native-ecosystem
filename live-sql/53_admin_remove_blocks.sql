-- Admin: see who blocked whom for a user (call + chat blocks) and remove a block. users.manage, reason required, audited.
create or replace function public.admin_user_blocks_checked(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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

create or replace function public.admin_remove_block_checked(p_kind text, p_blocker uuid, p_blocked uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('users.manage'); why text := nullif(btrim(p_reason), ''); n int;
begin
  if why is null or char_length(why) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  if p_kind = 'call' then delete from safety.user_blocks where blocker_id = p_blocker and blocked_id = p_blocked;
  elsif p_kind = 'chat' then delete from chat.message_blocks where blocker_id = p_blocker and blocked_id = p_blocked;
  else raise exception 'bad_kind' using errcode = '22023'; end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform admin_core.write_audit(actor, 'users.block_remove', 'profile', p_blocker::text, why,
    jsonb_build_object('kind', p_kind, 'blocked', p_blocked), jsonb_build_object('removed', true), 'rpc');
end $$;

revoke all on function public.admin_user_blocks_checked(uuid), public.admin_remove_block_checked(text,uuid,uuid,text) from public, anon;
grant execute on function public.admin_user_blocks_checked(uuid), public.admin_remove_block_checked(text,uuid,uuid,text) to authenticated;
