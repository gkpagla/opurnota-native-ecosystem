package app.opurnota.paysms

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat

object Notify {
  fun ensure(c: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val m = c.getSystemService(NotificationManager::class.java)
    m.createNotificationChannel(NotificationChannel("keep", "চলমান", NotificationManager.IMPORTANCE_LOW))
    m.createNotificationChannel(NotificationChannel("money", "টাকা যোগ (শব্দসহ)", NotificationManager.IMPORTANCE_HIGH))
    m.createNotificationChannel(NotificationChannel("alert", "জরুরি", NotificationManager.IMPORTANCE_HIGH))
  }
  fun keep(c: Context): Notification { ensure(c)
    return NotificationCompat.Builder(c, "keep").setSmallIcon(android.R.drawable.stat_notify_sync)
      .setContentTitle("Opurnota SMS রিসিভার চালু").setContentText((Store.diag(c) + " | " + Store.status(c)).trim(' ', '|')).setOngoing(true).build() }
  fun show(c: Context, title: String, text: String, id: Int) { ensure(c)
    val n = NotificationCompat.Builder(c, "money").setSmallIcon(android.R.drawable.stat_notify_chat)
      .setContentTitle(title).setContentText(text).setDefaults(Notification.DEFAULT_ALL).setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_HIGH).build()
    try { c.getSystemService(NotificationManager::class.java).notify(id, n) } catch (_: Exception) {} }
}
