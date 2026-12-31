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

/** Keeps granted microphone/camera access eligible when an ongoing Agora call goes background.
 * Started only from the visible app after call permissions; never resumed after reboot. */
class ActiveCallService : Service() {
  companion object {
    fun start(c: Context, video: Boolean, callId: String? = null): Boolean = try {
      ContextCompat.startForegroundService(c, Intent(c, ActiveCallService::class.java).putExtra("video", video).putExtra("callId", callId)); true
    } catch (_: Exception) { false }
    fun stop(c: Context) { c.stopService(Intent(c, ActiveCallService::class.java)) }
  }
  @Volatile private var callId: String? = null
  private var beat: Thread? = null
  override fun onBind(intent: Intent?): IBinder? = null

  /** Server heartbeat every 2.5 s while the app is not in front. In front, JS sends it; this only
   * covers lock/background, where React Native timers pause and the server would end the call. */
  private fun startBeat() {
    if (beat?.isAlive == true) return
    beat = Thread {
      try {
        while (!Thread.currentThread().isInterrupted) {
          val id = callId
          if (id != null && !PresenceAuth.foreground) runCatching { PresenceAuth.confirmCall(applicationContext, id) }
          Thread.sleep(2500)
        }
      } catch (_: InterruptedException) { }
    }.also { it.isDaemon = true; it.start() }
  }
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!CallStore.isSignedIn(this) || intent == null) { stopSelf(); return START_NOT_STICKY }
    callId = intent.getStringExtra("callId")
    if (callId != null) startBeat()
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.createNotificationChannel(NotificationChannel("opurnota_active_call", "চলমান সেশন", NotificationManager.IMPORTANCE_LOW).apply {
      setSound(null, null); enableVibration(false)
    })
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val pi = launch?.let { PendingIntent.getActivity(this, 74, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
    val n = NotificationCompat.Builder(this, "opurnota_active_call")
      .setSmallIcon(R.drawable.ic_opurnota_notification).setContentTitle("সেশন চলছে")
      .setContentText("সেশনে ফিরতে এখানে চাপুন").setContentIntent(pi).setOngoing(true).setSilent(true).build()
    val type = if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or
      (if (intent.getBooleanExtra("video", false)) ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA else 0) else 0
    try { ServiceCompat.startForeground(this, 7304, n, type) }
    catch (_: Exception) { stopSelf() }
    return START_NOT_STICKY
  }
  override fun onDestroy() {
    callId = null
    beat?.interrupt()
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }
}
