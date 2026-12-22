package app.opurnota.call

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.ServiceCompat

/**
 * Foreground service that rings while a session request is open: call-style notification with
 * Answer / Decline, full-screen intent (lock screen), phone ringtone and vibration. Stops on answer,
 * decline, cancel from the server, or when the request expires (then a "missed session" notice).
 */
class IncomingCallService : Service() {
  companion object {
    const val ACTION_SHOW = "app.opurnota.call.SHOW"
    const val ACTION_DECLINE = "app.opurnota.call.DECLINE"
    const val ACTION_CANCEL = "app.opurnota.call.CANCEL"
    const val ACTION_STOP = "app.opurnota.call.STOP"
    const val EXTRA_DISPATCH = "dispatch_id"
    const val EXTRA_MEDIA = "media"
    const val EXTRA_EXPIRES = "expires_at_ms"
    const val EXTRA_TOPIC = "topic"
    const val EXTRA_CALLER = "caller"
    const val CHANNEL_RING = "opurnota_incoming_sessions"
    const val CHANNEL_MISSED = "opurnota_missed_sessions"
    const val NOTIFICATION_ID = 7301
    const val MISSED_ID = 7302

    @Volatile var currentDispatch: String? = null

    fun stop(context: Context) {
      Ringer.stop()
      context.stopService(Intent(context, IncomingCallService::class.java))
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIFICATION_ID)
      currentDispatch = null
    }

    fun ensureChannels(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (nm.getNotificationChannel(CHANNEL_RING) == null) {
        // Sound and vibration come from Ringer (looping phone ringtone), so the channel itself is silent.
        nm.createNotificationChannel(NotificationChannel(CHANNEL_RING, "ইনকামিং সেশন", NotificationManager.IMPORTANCE_HIGH).apply {
          description = "অতিথির সেশন রিকোয়েস্ট ফোন কলের মতো বাজবে"
          setSound(null, null)
          enableVibration(false)
          lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        })
      }
      if (nm.getNotificationChannel(CHANNEL_MISSED) == null) {
        nm.createNotificationChannel(NotificationChannel(CHANNEL_MISSED, "মিসড সেশন", NotificationManager.IMPORTANCE_DEFAULT))
      }
    }

    fun mediaLabel(media: String?) = if (media == "video") "ভিডিও সেশন" else "অডিও সেশন"

    /** FCM can be downgraded/OEM-restricted: don't crash if Android refuses a service start. */
    fun showFallback(context: Context, intent: Intent) {
      if (!CallStore.isSignedIn(context)) return
      val id = intent.getStringExtra(EXTRA_DISPATCH) ?: return
      val media = intent.getStringExtra(EXTRA_MEDIA) ?: "audio"
      val expires = intent.getLongExtra(EXTRA_EXPIRES, 0L)
      if (expires <= System.currentTimeMillis()) return
      ensureChannels(context)
      currentDispatch = id
      val immutable = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val screen = PendingIntent.getActivity(context, 1, IncomingCallActivity.intent(context,id,media,expires,null,null,intent.getStringExtra(EXTRA_CALLER)),immutable)
      val answer = PendingIntent.getActivity(context, 2, IncomingCallActivity.intent(context,id,media,expires,null,"answer",intent.getStringExtra(EXTRA_CALLER)),immutable)
      val decline = PendingIntent.getActivity(context, 3, IncomingCallActivity.intent(context,id,media,expires,null,"decline",intent.getStringExtra(EXTRA_CALLER)),immutable)
      val n = NotificationCompat.Builder(context, CHANNEL_RING).setSmallIcon(R.drawable.ic_opurnota_notification)
        .setContentTitle("ইনকামিং ${mediaLabel(media)}").setContentText("${intent.getStringExtra(EXTRA_CALLER) ?: "অপূর্নতা অতিথি"} কথা বলতে চান")
        .setCategory(NotificationCompat.CATEGORY_CALL).setPriority(NotificationCompat.PRIORITY_MAX)
        .setContentIntent(screen).setFullScreenIntent(screen,true).setOngoing(true)
        .setTimeoutAfter(expires-System.currentTimeMillis())
        .setStyle(NotificationCompat.CallStyle.forIncomingCall(Person.Builder().setName(intent.getStringExtra(EXTRA_CALLER) ?: "অপূর্নতা অতিথি").build(),decline,answer)).build()
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID,n)
      Ringer.start(context)
      Handler(Looper.getMainLooper()).postDelayed({ if (currentDispatch == id) stop(context) },expires-System.currentTimeMillis())
    }
  }

  private val handler = Handler(Looper.getMainLooper())
  private var timeout: Runnable? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_SHOW -> show(intent)
      ACTION_DECLINE -> {
        intent.getStringExtra(EXTRA_DISPATCH)?.let {
          CallStore.setPendingAction(this, it, "decline")
          PresenceWorker.enqueue(this, true, it)
        }
        finish()
      }
      ACTION_CANCEL -> {
        if (intent.getStringExtra(EXTRA_DISPATCH) == currentDispatch) finish()
      }
      else -> finish()
    }
    return START_NOT_STICKY
  }

  private fun show(intent: Intent) {
    val dispatchId = intent.getStringExtra(EXTRA_DISPATCH) ?: return finish()
    val media = intent.getStringExtra(EXTRA_MEDIA) ?: "audio"
    val expiresAt = intent.getLongExtra(EXTRA_EXPIRES, System.currentTimeMillis() + 30_000L)
    val topic = intent.getStringExtra(EXTRA_TOPIC)
    val callerName = intent.getStringExtra(EXTRA_CALLER) ?: "অপূর্নতা অতিথি"
    ensureChannels(this)
    currentDispatch = dispatchId

    val immutable = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val screen = IncomingCallActivity.intent(this, dispatchId, media, expiresAt, topic, null, callerName)
    val fullScreen = PendingIntent.getActivity(this, 1, screen, immutable)
    val answer = PendingIntent.getActivity(this, 2, IncomingCallActivity.intent(this, dispatchId, media, expiresAt, topic, "answer", callerName), immutable)
    val decline = PendingIntent.getService(this, 3,
      Intent(this, IncomingCallService::class.java).setAction(ACTION_DECLINE).putExtra(EXTRA_DISPATCH, dispatchId), immutable)

    val caller = Person.Builder().setName(callerName).setImportant(true).build()
    val notification = NotificationCompat.Builder(this, CHANNEL_RING)
      .setSmallIcon(R.drawable.ic_opurnota_notification)
      .setContentTitle("ইনকামিং ${mediaLabel(media)}")
      .setContentText(topic?.let { "বিষয়: $it" } ?: "$callerName কথা বলতে চান")
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setContentIntent(fullScreen)
      .setFullScreenIntent(fullScreen, true)
      .setTimeoutAfter(maxOf(1_000L, expiresAt - System.currentTimeMillis()))
      .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, decline, answer))
      .build()

    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL else 0
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type)
    } catch (_: Exception) {
      // Foreground start refused (e.g. OEM restriction): still post the notification.
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, notification)
    }
    Ringer.start(this)

    timeout?.let { handler.removeCallbacks(it) }
    timeout = Runnable { missed(media) }.also { handler.postDelayed(it, maxOf(1_000L, expiresAt - System.currentTimeMillis())) }
  }

  private fun missed(media: String) {
    val dispatchId = currentDispatch
    finish()
    val open = packageManager.getLaunchIntentForPackage(packageName)
      ?.putExtra("type", "missed_session")?.putExtra("dispatch_id", dispatchId)
    val pi = open?.let { PendingIntent.getActivity(this, 4, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
    val n = NotificationCompat.Builder(this, CHANNEL_MISSED)
      .setSmallIcon(R.drawable.ic_opurnota_notification)
      .setContentTitle("মিসড ${mediaLabel(media)}")
      .setContentText("একজন অতিথি কথা বলতে চেয়েছিলেন")
      .setCategory(NotificationCompat.CATEGORY_MISSED_CALL)
      .setAutoCancel(true)
      .setContentIntent(pi)
      .build()
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(MISSED_ID, n)
  }

  private fun finish() {
    timeout?.let { handler.removeCallbacks(it) }
    timeout = null
    Ringer.stop()
    IncomingCallActivity.closeIfOpen()
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIFICATION_ID)
    currentDispatch = null
    stopSelf()
  }

  override fun onDestroy() {
    timeout?.let { handler.removeCallbacks(it) }
    Ringer.stop()
    super.onDestroy()
  }
}
