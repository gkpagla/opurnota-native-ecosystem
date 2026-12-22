drop trigger if exists admin_push_support_message on public.support_messages;
drop trigger if exists admin_push_cash_request on public.cash_requests;
do $$ begin if to_regclass('payout.requests') is not null then drop trigger if exists admin_push_payout_request on payout.requests; end if; end $$;
drop policy if exists support_photos_read on storage.objects;
drop policy if exists support_photos_insert on storage.objects;
drop function if exists public.support_photo_upload_ok(uuid);
drop function if exists public.admin_app_push_register(text), public.admin_app_push_unregister(text),
  public.send_support_photo(uuid, text), public.admin_app_thread(uuid, timestamptz);
drop schema if exists admin_push cascade;
-- Photos stay in the bucket and the attachment_path column stays (harmless); delete them by hand if wanted.
