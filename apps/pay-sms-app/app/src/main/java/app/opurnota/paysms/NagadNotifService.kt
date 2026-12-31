package app.opurnota.paysms

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/** Reads ONLY notifications of the real Nagad app (package com.konasl.nagad). Every other app is ignored and never stored. */
class NagadNotifService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    val n = sbn ?: return
    if (n.packageName != PKG) return
    val x = n.notification.extras
    val title = x.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val text = (x.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: x.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
    if (text.isBlank()) return
    Store.push(this, PKG, "$title\n$text", n.postTime)
    Thread { Api.flush(this) }.start()
    SyncService.start(this)
  }
  companion object { const val PKG = "com.konasl.nagad" }
}
