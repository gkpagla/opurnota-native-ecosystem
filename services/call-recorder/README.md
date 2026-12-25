# Call recording device test

Apply the recording SQL to test Supabase. Configure the Worker with test SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ADMIN_ORIGIN and private R2 binding REC_BUCKET. Set EXPO_PUBLIC_CALL_RECORDER_URL for both Guest and Listener builds and NEXT_PUBLIC_CALL_RECORDER_URL for the admin build.

Select either test participant and turn recording on. On two phones, test one instant audio call and one instant video call. Each device records the other party. After hangup, download both tracks from Admin Web. Verify expected audio/video, expiry after 60 minutes (R2 cleanup runs every 5 minutes), and normal calls with the switch Off and the Worker unreachable. Keep each test file under 90 MiB.

This branch requires device verification before production. No Agora Cloud Recording credentials are needed.
