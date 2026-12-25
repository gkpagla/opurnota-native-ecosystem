drop function if exists public.call_rec_capture(uuid), public.call_rec_can_upload(uuid, int), public.admin_call_recording_download(uuid), public.admin_call_recordings_checked(integer),
  public.admin_set_call_recording_settings(boolean, uuid[]), public.admin_call_recording_settings(),
  public.call_rec_pending(), public.call_rec_mark(uuid, text, jsonb, text);
drop schema if exists call_rec cascade;
