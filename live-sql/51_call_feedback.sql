-- After-call feedback ("ভালো লেগেছে" / "ভালো লাগেনি"), both sides. Additive: new table + 2 new functions only.
-- Saved privately: only admin reads it. Never shown to the other person, never part of any star rating or public average.
-- One answer per person per connected call, within 7 days of the call ending.
-- Rollback: live-sql/51_call_feedback_rollback.sql
begin;
create schema if not exists safety;
create table if not exists safety.call_feedback (
  dispatch_id uuid not null,
  from_user uuid not null,
  about_user uuid not null,
  kind text not null check (kind in ('liked', 'disliked')),
  created_at timestamptz not null default now(),
  primary key (dispatch_id, from_user)
);
create index if not exists call_feedback_created_idx on safety.call_feedback (created_at desc);
alter table safety.call_feedback enable row level security;
revoke all on safety.call_feedback from public, anon, authenticated;

create or replace function public.safety_call_feedback(p_dispatch uuid, p_kind text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  me uuid := auth.uid();
  c uuid; l uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_kind not in ('liked', 'disliked') then raise exception 'Unknown choice' using errcode = '22023'; end if;
  select d.caller_id, d.listener_id into c, l from public.cash_dispatches d
  where d.id = p_dispatch and d.state = 'closed' and d.media_at is not null
    and d.closed_at > now() - interval '7 days' and (d.caller_id = me or d.listener_id = me);
  if c is null or l is null then raise exception 'Session not found' using errcode = '22023'; end if;
  insert into safety.call_feedback(dispatch_id, from_user, about_user, kind)
  values (p_dispatch, me, case when me = c then l else c end, p_kind)
  on conflict (dispatch_id, from_user) do nothing;
  if not found then raise exception 'Already sent' using errcode = '23505'; end if;
end;
$$;

create or replace function public.admin_call_feedback(p_kind text default 'all', p_limit integer default 200)
returns table(created_at timestamptz, kind text, dispatch_id uuid, from_id uuid, from_name text, from_role text,
              about_id uuid, about_name text, about_role text)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return query
    select f.created_at, f.kind, f.dispatch_id, f.from_user, fp.nickname, fp.role, f.about_user, ap.nickname, ap.role
    from safety.call_feedback f
    left join public.profiles fp on fp.id = f.from_user
    left join public.profiles ap on ap.id = f.about_user
    where p_kind = 'all' or f.kind = p_kind
    order by f.created_at desc
    limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;
revoke all on function public.safety_call_feedback(uuid, text), public.admin_call_feedback(text, integer) from public, anon;
grant execute on function public.safety_call_feedback(uuid, text), public.admin_call_feedback(text, integer) to authenticated;
commit;
