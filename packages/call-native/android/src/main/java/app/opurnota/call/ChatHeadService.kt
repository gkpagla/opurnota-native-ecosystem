package app.opurnota.call

import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView

/**
 * Messenger-style floating chat head for the Admin app. Shown only when the admin allowed
 * "display over other apps". Holds no message text: only the first letter of the name and the
 * unread count. Stops itself on tap, drag-to-X, or after 10 minutes.
 */
class ChatHeadService : Service() {
  private var wm: WindowManager? = null
  private var head: FrameLayout? = null
  private var target: TextView? = null
  private var badge: TextView? = null
  private var circle: TextView? = null
  private var params: WindowManager.LayoutParams? = null
  private var count = 0
  private var conversation = ""
  private val handler = Handler(Looper.getMainLooper())
  private val stopper = Runnable { stopSelf() }

  override fun onBind(i: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    startAsForeground()
    if (!canShow(this)) { stopSelf(); return START_NOT_STICKY }
    conversation = intent?.getStringExtra("conversation_id") ?: conversation
    val name = intent?.getStringExtra("name") ?: ""
    count += 1
    try { ensureViews() } catch (_: Exception) { stopSelf(); return START_NOT_STICKY }
    circle?.text = name.trim().take(1).ifEmpty { "?" }
    badge?.text = count.toString()
    handler.removeCallbacks(stopper); handler.postDelayed(stopper, 10 * 60_000L)
    return START_NOT_STICKY
  }

  /** Foreground service (specialUse) so Android does not stop it while the head is shown; minimal silent notification. */
  private fun startAsForeground() {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
    if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(android.app.NotificationChannel("opurnota_chathead_v1", "চ্যাট হেড", android.app.NotificationManager.IMPORTANCE_MIN))
    val n = androidx.core.app.NotificationCompat.Builder(this, "opurnota_chathead_v1").setSmallIcon(R.drawable.ic_opurnota_notification)
      .setContentTitle("চ্যাট হেড চালু").setPriority(androidx.core.app.NotificationCompat.PRIORITY_MIN).setOngoing(true).build()
    try {
      if (Build.VERSION.SDK_INT >= 34) startForeground(7411, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(7411, n)
    } catch (_: Exception) {}
  }

  private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

  private fun oval(color: Int) = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(color) }

  private fun ensureViews() {
    if (head != null) return
    val w = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    wm = w
    val type = if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE
    val flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
    val size = dp(64)
    val screenW = resources.displayMetrics.widthPixels
    val screenH = resources.displayMetrics.heightPixels

    val x = TextView(this).apply {
      text = "\u2715"; setTextColor(Color.WHITE); textSize = 24f; gravity = Gravity.CENTER
      background = oval(0x99000000.toInt()); visibility = View.GONE
    }
    val xp = WindowManager.LayoutParams(dp(60), dp(60), type, flags, PixelFormat.TRANSLUCENT).apply {
      gravity = Gravity.TOP or Gravity.START; this.x = screenW / 2 - dp(30); y = screenH - dp(170)
    }
    w.addView(x, xp); target = x

    val c = TextView(this).apply {
      setTextColor(Color.WHITE); textSize = 26f; typeface = Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER
      background = oval(0xFF0E8679.toInt()).also { it.setStroke(dp(3), Color.WHITE) }
    }
    val b = TextView(this).apply {
      setTextColor(Color.WHITE); textSize = 12f; typeface = Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER
      background = oval(0xFFF97316.toInt()); minWidth = dp(22); minHeight = dp(22)
    }
    val root = FrameLayout(this)
    root.addView(c, FrameLayout.LayoutParams(size, size))
    root.addView(b, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END))
    val p = WindowManager.LayoutParams(size + dp(6), size + dp(6), type, flags, PixelFormat.TRANSLUCENT).apply {
      gravity = Gravity.TOP or Gravity.START; this.x = screenW - size - dp(8); y = screenH / 3
    }
    params = p; head = root; circle = c; badge = b

    var downX = 0f; var downY = 0f; var startX = 0; var startY = 0; var moved = false
    root.setOnTouchListener { _, e ->
      when (e.action) {
        MotionEvent.ACTION_DOWN -> { downX = e.rawX; downY = e.rawY; startX = p.x; startY = p.y; moved = false; true }
        MotionEvent.ACTION_MOVE -> {
          val dx = e.rawX - downX; val dy = e.rawY - downY
          if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) { moved = true; x.visibility = View.VISIBLE }
          p.x = startX + dx.toInt(); p.y = startY + dy.toInt()
          try { w.updateViewLayout(root, p) } catch (_: Exception) {}
          true
        }
        MotionEvent.ACTION_UP -> {
          x.visibility = View.GONE
          if (!moved) openChat()
          else if (overTarget(p, xp, size)) stopSelf()
          else { p.x = if (p.x + size / 2 < screenW / 2) dp(8) else screenW - size - dp(8); try { w.updateViewLayout(root, p) } catch (_: Exception) {} }
          true
        }
        else -> false
      }
    }
    w.addView(root, p)
  }

  private fun overTarget(p: WindowManager.LayoutParams, xp: WindowManager.LayoutParams, size: Int): Boolean {
    val cx = p.x + size / 2; val cy = p.y + size / 2
    return Math.abs(cx - (xp.x + dp(30))) < dp(60) && Math.abs(cy - (xp.y + dp(30))) < dp(60)
  }

  private fun openChat() {
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    if (launch != null) {
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        .putExtra("type", "chat_message").putExtra("conversation_id", conversation)
      try { startActivity(launch) } catch (_: Exception) {}
    }
    stopSelf()
  }

  override fun onDestroy() {
    handler.removeCallbacks(stopper)
    try { head?.let { wm?.removeView(it) } } catch (_: Exception) {}
    try { target?.let { wm?.removeView(it) } } catch (_: Exception) {}
    head = null; target = null
    super.onDestroy()
  }

  companion object {
    fun canShow(c: Context) = Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c)
    fun show(c: Context, conversation: String, name: String) {
      if (!canShow(c)) return
      try {
        androidx.core.content.ContextCompat.startForegroundService(c, Intent(c, ChatHeadService::class.java).putExtra("conversation_id", conversation).putExtra("name", name))
      } catch (_: Exception) {}
    }
    fun dismiss(c: Context) { try { c.stopService(Intent(c, ChatHeadService::class.java)) } catch (_: Exception) {} }
  }
}
