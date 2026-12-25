drop function if exists public.admin_call_recording_download(uuid), public.admin_call_recordings_checked(integer),
  public.admin_set_call_recording_settings(boolean, text, text), public.admin_call_recording_settings(),
  public.call_rec_pending(), public.call_rec_mark(uuid, text, text, text, jsonb, text),
  public.call_recording_begin(uuid), public.call_recording_ack(uuid), public.call_recording_notice();
drop schema if exists call_rec cascade;
