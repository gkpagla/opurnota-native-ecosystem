package app.opurnota.paysms

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/** Reads ONLY notifications of the payment apps on the server's list (bKash/Nagad/Rocket). Every other app is ignored and never stored. OTP/PIN texts are dropped. */
class PayNotifService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    val n = sbn ?: return
    if (!Store.apps(this).contains(n.packageName)) return
    val x = n.notification.extras
    val title = x.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val text = (x.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: x.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
    if (text.isBlank()) return
    if (Regex("otp|\\bpin\\b|পিন|ওটিপি|verification|ভেরিফিকেশন|password|পাসওয়ার্ড|one.?time", RegexOption.IGNORE_CASE).containsMatchIn(title + " " + text)) return
    Store.push(this, n.packageName, "$title\n$text", n.postTime)
    Thread { Api.flush(this) }.start()
    SyncService.start(this)
  }
}
