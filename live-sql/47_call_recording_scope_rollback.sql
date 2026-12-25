-- After this, re-run the 4-argument admin_set_call_recording_settings and eligible() from 46.
drop function if exists public.admin_call_recording_profiles(text, text), public.admin_set_call_recording_settings(boolean, uuid[], text, text, boolean, boolean);
alter table call_rec.settings drop column if exists all_guests, drop column if exists all_listeners;
