alter table call_rec.settings add column if not exists retention_hours integer not null default 1 check (retention_hours > 0);

create or replace function public.admin_recording_retention(p_hours integer default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_hours is not null then
    if p_hours < 1 then raise exception 'Enter a positive number of hours'; end if;
    update call_rec.settings set retention_hours = p_hours, updated_at = now(), updated_by = actor where id;
  end if;
  return (select retention_hours from call_rec.settings where id);
end;
$$;
revoke all on function public.admin_recording_retention(integer) from public, anon;
grant execute on function public.admin_recording_retention(integer) to authenticated;

create or replace function public.call_rec_mark(p_id uuid, p_status text, p_files jsonb, p_error text) returns void
language sql security definer set search_path = '' as $$
  update call_rec.recordings set
    status = p_status,
    files = coalesce(p_files, files), error = p_error,
    ended_at = case when p_status in ('uploaded','failed') then coalesce(ended_at, now()) else ended_at end,
    uploaded_at = case when p_status = 'uploaded' then coalesce(uploaded_at, now()) else uploaded_at end,
    delete_after = case when p_status = 'uploaded' then coalesce(uploaded_at, now()) + (select make_interval(hours => retention_hours) from call_rec.settings where id) else delete_after end
  where id = p_id and (status = 'starting' or p_status = 'deleted');
$$;
