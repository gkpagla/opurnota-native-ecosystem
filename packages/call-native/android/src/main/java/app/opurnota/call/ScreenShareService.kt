package app.opurnota.call

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** Foreground service Android requires while the screen is shared (type mediaProjection) and that keeps the
 * microphone usable for the support voice chat. Started only after the user accepted AND allowed screen capture.
 * Shows a clear notification with a Stop button. Never restarts by itself. */
class ScreenShareService : Service() {
  companion object {
    @Volatile var running = false
    fun start(c: Context): Boolean = try {
      ContextCompat.startForegroundService(c, Intent(c, ScreenShareService::class.java)); true
    } catch (_: Exception) { false }
    fun stop(c: Context) { c.stopService(Intent(c, ScreenShareService::class.java)) }
    const val ACTION_STOP = "app.opurnota.call.STOP_SCREEN_SHARE"
  }
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) { stopSelf(); return START_NOT_STICKY }
    if (intent == null || !CallStore.isSignedIn(this)) { stopSelf(); return START_NOT_STICKY }
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.createNotificationChannel(NotificationChannel("opurnota_screen_share", "স্ক্রিন শেয়ার", NotificationManager.IMPORTANCE_LOW).apply {
      setSound(null, null); enableVibration(false)
    })
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val open = launch?.let { PendingIntent.getActivity(this, 75, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
    val stop = PendingIntent.getService(this, 76, Intent(this, ScreenShareService::class.java).setAction(ACTION_STOP),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val n = NotificationCompat.Builder(this, "opurnota_screen_share")
      .setSmallIcon(R.drawable.ic_opurnota_notification).setContentTitle("আপনার স্ক্রিন সাপোর্টকে দেখানো হচ্ছে")
      .setContentText("মাইক চালু আছে। বন্ধ করতে 'বন্ধ করুন' চাপুন।").setContentIntent(open).setOngoing(true).setSilent(true)
      .addAction(0, "বন্ধ করুন", stop).build()
    val type = if (Build.VERSION.SDK_INT >= 30) {
      var t = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      if (Build.VERSION.SDK_INT >= 29) t = t or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
      t
    } else 0
    try { ServiceCompat.startForeground(this, 7305, n, type); running = true }
    catch (_: Exception) { stopSelf() }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    running = false
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }
}
