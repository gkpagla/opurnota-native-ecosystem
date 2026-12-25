-- Back to 45: re-apply live-sql/45_call_recording_media_filter.sql after this (with its UPDATE needing "where id").
drop function if exists public.call_rec_notice(uuid), public.call_rec_ack(uuid), public.call_rec_fail(uuid, text),
  public.admin_set_call_recording_settings(boolean, uuid[], text, text);
drop function if exists call_rec.eligible(uuid, uuid);
drop table if exists call_rec.acks;
alter table call_rec.settings drop column if exists notice;
