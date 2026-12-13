# Next tasks

1. GK: review/merge booking backend PR; staging e apply korar approval (sandbox only ekhon).
2. Native thread: booking screen e `LiveBookingAdapter` wire (heartbeat ~10 s, countdown 0 te `tick`, Listener due `myDue()`), staging approval er por.
3. Admin thread: `/bookings` page live RPC already matches (`admin_booking_overview/cancel/review_no_show`); optional technical refund button (`admin_booking_technical_refund`).
4. Staging: `booking_sweep()` per-minute cron (service role).
5. Step 8 wallet/payout: Listener withdrawal screen e booking due dekhano.
6. Step 11 APK beta, step 12 prod rollout (GK approval).
