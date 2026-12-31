-- Rollback 58: switch everything off (safest, keeps data). To restore old functions run live-sql/56_video_call_chat_charge.sql + 21_paid_chat.sql chat_send/chat_status again.
update chat.gift_settings set call_audio_on = false, call_video_on = false, gift_on = false;
