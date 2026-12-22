package app.opurnota.call

import android.Manifest
import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.view.WindowManager
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

class OpurnotaCallModule : Module() {
  companion object {
    private var instance: WeakReference<OpurnotaCallModule>? = null
    fun emitTokenChanged(token: String) {
      instance?.get()?.sendEvent("onPushToken", mapOf("token" to token))
    }
  }

  private var pendingShare: Promise? = null

  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("No React context")

  override fun definition() = ModuleDefinition {
    Name("OpurnotaCall")
    Events("onPushToken", "onNotificationOpen")

    OnCreate {
      instance = WeakReference(this@OpurnotaCallModule)
      applyOverLock()
      ensureChatChannel()
    }
    OnActivityEntersForeground {
      PresenceAuth.foreground = true; ChatHeadService.dismiss(context); applyOverLock()
      appContext.currentActivity?.let { activity -> activity.runOnUiThread { CallDeviceFeatures.applyCapture(activity) } }
    }
    OnActivityEntersBackground { PresenceAuth.foreground = false }
    OnNewIntent { intent ->
      NotificationTargets.capture(intent)?.let { sendEvent("onNotificationOpen", it) }
    }
    Function("takeNotificationTarget") {
      NotificationTargets.capture(appContext.currentActivity?.intent)
      NotificationTargets.take()
    }

    AsyncFunction("authGetItem") { key: String -> PresenceAuth.get(context, key) }
    AsyncFunction("authSetItem") { key: String, value: String -> PresenceAuth.put(context, key, value) }
    AsyncFunction("authRemoveItem") { key: String -> PresenceAuth.remove(context, key) }
    AsyncFunction("configurePresence") { url: String, apiKey: String -> PresenceAuth.configure(context, url, apiKey) }
    AsyncFunction("downloadAndInstallApk") { url: String, hash: String, size: Double, version: Double ->
      ApkUpdates.downloadAndInstall(context, url, hash, size.toLong(), version.toLong())
    }
    AsyncFunction("setCaptureBlocked") { owner: String, blocked: Boolean, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) promise.reject("NO_ACTIVITY", "অ্যাপ খুলে আবার চেষ্টা করুন", null)
      else activity.runOnUiThread {
        CallDeviceFeatures.capture(activity, owner, blocked)
        promise.resolve(null)
      }
    }
    Function("setProximity") { enabled: Boolean -> CallDeviceFeatures.setProximity(context, enabled) }
    Function("setCallMediaActive") { active: Boolean, video: Boolean, callId: String? ->
      if (active) ActiveCallService.start(context, video, callId) else { ActiveCallService.stop(context); true }
    }
    OnDestroy { CallDeviceFeatures.releaseProximity() }

    // Support screen share: the user's own consent dialog first, then the foreground service Android requires.
    AsyncFunction("prepareScreenShare") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) { promise.resolve(false); return@AsyncFunction }
      pendingShare?.resolve(false)
      pendingShare = promise
      val manager = activity.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as android.media.projection.MediaProjectionManager
      activity.startActivityForResult(manager.createScreenCaptureIntent(), 7311)
    }
    OnActivityResult { _, payload ->
      if (payload.requestCode == 7311) {
        val ok = payload.resultCode == android.app.Activity.RESULT_OK && ScreenShareService.start(context)
        pendingShare?.resolve(ok); pendingShare = null
      }
    }
    Function("stopScreenShare") { ScreenShareService.stop(context) }
    Function("isScreenShareRunning") { ScreenShareService.running }

    /** FCM token for this phone, or null when Firebase is not set up in this build. */
    AsyncFunction("getPushToken") { promise: Promise ->
      try {
        if (FirebaseApp.getApps(context).isEmpty() && FirebaseApp.initializeApp(context) == null) {
          promise.resolve(null)
          return@AsyncFunction
        }
        FirebaseMessaging.getInstance().token
          .addOnSuccessListener { CallStore.setPendingToken(context, it); promise.resolve(it) }
          .addOnFailureListener { promise.resolve(null) }
      } catch (_: Exception) {
        promise.resolve(null)
      }
    }

    AsyncFunction("deletePushToken") { promise: Promise ->
      try {
        if (FirebaseApp.getApps(context).isEmpty()) { promise.resolve(null); return@AsyncFunction }
        FirebaseMessaging.getInstance().deleteToken()
          .addOnCompleteListener { promise.resolve(null) }
      } catch (_: Exception) {
        promise.resolve(null)
      }
    }

    Function("setSignedIn") { signedIn: Boolean ->
      CallStore.setSignedIn(context, signedIn)
      if (signedIn) PresenceService.start(context)
      if (!signedIn) {
        ActiveCallService.stop(context)
        PresenceService.stop(context)
        NotificationTargets.clear()
        IncomingCallService.stop(context)
      }
    }

    Function("takePendingAction") { CallStore.takePendingAction(context) }

    /** In-app ringing (app on screen): same phone ringtone and vibration. */
    Function("startRinging") { Ringer.start(context) }
    Function("stopRinging") {
      Ringer.stop()
      IncomingCallService.stop(context)
    }

    /**
     * Keep the session screen visible over the lock screen while a session is active (JS turns it
     * off as soon as the session ends). Capped at 2 hours in case JS never gets to turn it off.
     * While the phone is locked, JS shows only the session screen or a cover, never the app tabs.
     */
    Function("setOverLockScreen") { on: Boolean ->
      CallStore.setOverLockUntil(context, if (on) System.currentTimeMillis() + 2 * 60 * 60_000L else 0L)
      applyOverLock()
    }

    Function("isDeviceLocked") {
      (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
    }

    Function("getReadiness") {
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      mapOf(
        "notifications" to ((Build.VERSION.SDK_INT < 33 ||
          ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) && nm.areNotificationsEnabled()),
        "fullScreen" to (Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent()),
        "chatAlerts" to (nm.getNotificationChannel("opurnota_chat_v1")?.let {
          it.importance >= NotificationManager.IMPORTANCE_HIGH && it.sound != null
        } ?: false),
        "batteryUnrestricted" to pm.isIgnoringBatteryOptimizations(context.packageName),
        "firebase" to (FirebaseApp.getApps(context).isNotEmpty() || runCatching { FirebaseApp.initializeApp(context) != null }.getOrDefault(false)),
        "manufacturer" to Build.MANUFACTURER,
        "sdk" to Build.VERSION.SDK_INT
      )
    }

    Function("canDrawOverlays") { ChatHeadService.canShow(context) }

    Function("openSettings") { which: String ->
      val pkg = Uri.parse("package:" + context.packageName)
      val intent = when (which) {
        "install" -> Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, pkg)
        "fullScreen" -> if (Build.VERSION.SDK_INT >= 34) Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg) else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)
        "overlay" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkg)
        "battery" -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkg)
        "notifications" -> if (Build.VERSION.SDK_INT >= 26) {
          val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
          if (nm.areNotificationsEnabled()) Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).putExtra(Settings.EXTRA_CHANNEL_ID, "opurnota_chat_v1")
          else Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        } else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)
        else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)
      }.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try { context.startActivity(intent) } catch (_: Exception) {
        context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }
  }

  /**
   * Chat message notifications (sent by the server with channel_id opurnota_chat_v1). The channel must exist on the phone
   * before the first message, with HIGH importance, so Android shows the heads-up popup with sound and vibration.
   */
  private fun ensureChatChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    try {
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (nm.getNotificationChannel("opurnota_chat_v1") == null) {
        val ch = android.app.NotificationChannel("opurnota_chat_v1", "বার্তা", NotificationManager.IMPORTANCE_HIGH)
        ch.description = "নতুন চ্যাট বার্তার নোটিফিকেশন"
        ch.enableVibration(true)
        ch.vibrationPattern = longArrayOf(0, 250, 150, 250)
        ch.lockscreenVisibility = android.app.Notification.VISIBILITY_PRIVATE
        nm.createNotificationChannel(ch)
      }
    } catch (_: Exception) {}
  }

  private fun applyOverLock() {
    val activity = appContext.currentActivity ?: return
    val on = CallStore.overLockUntil(activity) > System.currentTimeMillis()
    activity.runOnUiThread {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        activity.setShowWhenLocked(on)
        activity.setTurnScreenOn(on)
      } else {
        @Suppress("DEPRECATION")
        val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        if (on) activity.window.addFlags(flags) else activity.window.clearFlags(flags)
      }
    }
  }
}
