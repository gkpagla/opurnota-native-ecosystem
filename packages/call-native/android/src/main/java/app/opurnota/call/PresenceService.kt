package app.opurnota.call

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Owner-requested signed-in reachability. No microphone/camera or availability toggle.
 * A silent, visible foreground notification is required by Android for continuous execution. */
class PresenceService : Service() {
  companion object {
    private const val CHANNEL = "opurnota_presence_v1"
    private const val ID = 7303
    fun start(c: Context) {
      if (!CallStore.isSignedIn(c)) return
      try { ContextCompat.startForegroundService(c, Intent(c, PresenceService::class.java)) }
      catch (_: Exception) { PresenceWorker.enqueue(c, false) }
    }
    fun stop(c: Context) { c.stopService(Intent(c, PresenceService::class.java)) }
  }
  private val executor = Executors.newSingleThreadScheduledExecutor()
  private var wake: PowerManager.WakeLock? = null
  private var started = false
  override fun onBind(intent: Intent?): IBinder? = null
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!CallStore.isSignedIn(this)) { stopSelf(); return START_NOT_STICKY }
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.createNotificationChannel(NotificationChannel(CHANNEL, "অনলাইন সংযোগ", NotificationManager.IMPORTANCE_LOW).apply {
      setSound(null, null); enableVibration(false); setShowBadge(false)
    })
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val open = launch?.let { PendingIntent.getActivity(this, 73, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
    val notification = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.ic_opurnota_notification).setContentTitle("অপূর্ণতা চালু আছে")
      .setContentText("অনলাইন সংযোগ সচল রাখা হচ্ছে")
      .setContentIntent(open).setOngoing(true).setSilent(true).setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE).build()
    try {
      ServiceCompat.startForeground(this, ID, notification,
        if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0)
    } catch (_: Exception) { stopSelf(); return START_NOT_STICKY }
    if (!started) {
      started = true
      wake = (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "$packageName:presence").apply { setReferenceCounted(false) }
      executor.scheduleAtFixedRate({
        if (!CallStore.isSignedIn(this)) { stopSelf(); return@scheduleAtFixedRate }
        try {
          // Bounded wake lock, renewed each minute; released on logout/service destruction.
          // Battery-optimized Doze may still suspend network: the permission screen explains it.
          wake?.acquire(120_000L)
          PresenceAuth.ack(this, allowForeground = true)
        } catch (_: Exception) { /* never mark a failed network request as online */ }
      }, 0, 60, TimeUnit.SECONDS)
    }
    return START_STICKY
  }
  override fun onDestroy() {
    executor.shutdownNow()
    wake?.let { if (it.isHeld) it.release() }
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }
}

class PresenceBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
      PresenceService.start(context)
    }
  }
}
