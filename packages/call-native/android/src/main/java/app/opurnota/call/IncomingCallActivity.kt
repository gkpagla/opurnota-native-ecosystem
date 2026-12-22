package app.opurnota.call

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.lang.ref.WeakReference

/**
 * Full-screen incoming session screen, shown over the lock screen like a phone call.
 * Answer opens the app (which accepts the request); Decline stops ringing.
 */
class IncomingCallActivity : Activity() {
  companion object {
    private const val EXTRA_ACTION = "opurnota_action"
    private var current: WeakReference<IncomingCallActivity>? = null

    fun intent(context: Context, dispatchId: String, media: String, expiresAt: Long, topic: String?, action: String?, caller: String? = null): Intent =
      Intent(context, IncomingCallActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
        .putExtra(IncomingCallService.EXTRA_DISPATCH, dispatchId)
        .putExtra(IncomingCallService.EXTRA_MEDIA, media)
        .putExtra(IncomingCallService.EXTRA_EXPIRES, expiresAt)
        .putExtra(IncomingCallService.EXTRA_TOPIC, topic)
        .putExtra(EXTRA_ACTION, action)
        .putExtra(IncomingCallService.EXTRA_CALLER, caller)

    fun closeIfOpen() {
      val a = current?.get() ?: return
      a.runOnUiThread { if (!a.isFinishing) a.finish() }
    }
  }

  private val handler = Handler(Looper.getMainLooper())

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    current = WeakReference(this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    handle(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handle(intent)
  }

  private fun handle(intent: Intent) {
    if (!CallStore.isSignedIn(this)) return finish()
    val dispatchId = intent.getStringExtra(IncomingCallService.EXTRA_DISPATCH) ?: return finish()
    val media = intent.getStringExtra(IncomingCallService.EXTRA_MEDIA) ?: "audio"
    val topic = intent.getStringExtra(IncomingCallService.EXTRA_TOPIC)
    val expiresAt = intent.getLongExtra(IncomingCallService.EXTRA_EXPIRES, 0L)
    if (expiresAt in 1..System.currentTimeMillis()) return finish()
    if (intent.getStringExtra(EXTRA_ACTION) == "answer") return answer(dispatchId)
    if (intent.getStringExtra(EXTRA_ACTION) == "decline") return decline(dispatchId)
    render(dispatchId, media, topic, intent.getStringExtra(IncomingCallService.EXTRA_CALLER) ?: "অপূর্নতা অতিথি")
    handler.removeCallbacksAndMessages(null)
    if (expiresAt > 0) handler.postDelayed({ if (!isFinishing) finish() }, expiresAt - System.currentTimeMillis())
  }

  private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

  private fun pill(label: String, color: Int, onClick: () -> Unit) = Button(this).apply {
    text = label
    setTextColor(Color.WHITE)
    textSize = 16f
    isAllCaps = false
    background = GradientDrawable().apply { cornerRadius = dp(32).toFloat(); setColor(color) }
    setPadding(dp(24), dp(14), dp(24), dp(14))
    setOnClickListener { onClick() }
  }

  private fun render(dispatchId: String, media: String, topic: String?, callerName: String) {
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setBackgroundColor(Color.parseColor("#062C30"))
      setPadding(dp(24), dp(72), dp(24), dp(56))
    }
    fun text(value: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
      text = value
      textSize = size
      setTextColor(color)
      gravity = Gravity.CENTER
      if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
      setPadding(0, dp(6), 0, dp(6))
    }
    root.addView(text("ইনকামিং ${IncomingCallService.mediaLabel(media)}", 16f, Color.parseColor("#6EE7B7")))
    root.addView(text(callerName, 30f, Color.WHITE, bold = true))
    topic?.let { root.addView(text("বিষয়: $it", 16f, Color.parseColor("#E2E8F0"))) }
    root.addView(LinearLayout(this), LinearLayout.LayoutParams(1, 0, 1f))
    val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
    val gap = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { setMargins(dp(8), 0, dp(8), 0) }
    row.addView(pill("প্রত্যাখ্যান", Color.parseColor("#E11D48")) { decline(dispatchId) }, gap)
    row.addView(pill("গ্রহণ করুন", Color.parseColor("#10B981")) { answer(dispatchId) }, LinearLayout.LayoutParams(gap))
    root.addView(row)
    setContentView(root)
  }

  private fun answer(dispatchId: String) {
    CallStore.setPendingAction(this, dispatchId, "answer")
    // Let the app show over the lock screen for this session only.
    CallStore.setOverLockUntil(this, System.currentTimeMillis() + 90_000L)
    IncomingCallService.stop(this)
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
      startActivity(it)
    }
    val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    if (km.isKeyguardLocked && !km.isDeviceSecure && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      // Swipe-only lock: remove it. A PIN/fingerprint lock stays; the session screen shows over it.
      km.requestDismissKeyguard(this, null)
    }
    finish()
  }

  private fun decline(dispatchId: String) {
    CallStore.setPendingAction(this, dispatchId, "decline")
    PresenceWorker.enqueue(this, true, dispatchId)
    IncomingCallService.stop(this)
    finish()
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    if (current?.get() === this) current = null
    super.onDestroy()
  }
}
