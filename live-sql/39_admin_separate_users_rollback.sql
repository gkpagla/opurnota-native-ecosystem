-- Restores the four block functions to their previous bodies; keeps the table (history). Run after lifting nothing else needed.
create or replace function safety.is_blocked_pair(p_a uuid, p_b uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from safety.user_blocks where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)); $$;
create or replace function safety.is_blocked_pair_media(p_a uuid, p_b uuid, p_media text) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from safety.user_blocks where ((blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a))
    and case p_media when 'audio' then audio when 'video' then video else true end); $$;
create or replace function safety.is_blocked_pair_full(p_a uuid, p_b uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from safety.user_blocks where ((blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)) and audio and video); $$;
create or replace function chat_private.pair_blocked(p_a uuid, p_b uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from chat.message_blocks where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)); $$;
drop function if exists public.admin_separate_users_checked(uuid, text, text);
drop function if exists public.admin_separations_checked(uuid);
drop function if exists public.admin_lift_separation_checked(uuid, text);
