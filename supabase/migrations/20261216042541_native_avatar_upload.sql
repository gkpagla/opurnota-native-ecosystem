-- Profile photos only. Public images are already displayed in the listener/contact directory.
-- Documents/selfies for KYC must NEVER be uploaded to this public bucket.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('avatars','avatars',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;

create policy "native_avatar_read_own" on storage.objects for select to authenticated
using(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "native_avatar_insert_own" on storage.objects for insert to authenticated
with check(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "native_avatar_update_own" on storage.objects for update to authenticated
using(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text)
with check(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "native_avatar_delete_own" on storage.objects for delete to authenticated
using(bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
