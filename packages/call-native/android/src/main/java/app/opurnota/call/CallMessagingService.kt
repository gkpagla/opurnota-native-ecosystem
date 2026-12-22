package app.opurnota.call

import android.app.ActivityManager
import android.content.Intent
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Receives the high-priority FCM data message the server sends for every new session request
 * (cash_offers insert). When the app is not on screen it starts IncomingCallService, which rings
 * like a normal phone call. When the app is on screen, the in-app screen handles it.
 */
class CallMessagingService : FirebaseMessagingService() {
  override fun onNewToken(token: String) {
    CallStore.setPendingToken(this, token)
    OpurnotaCallModule.emitTokenChanged(token)
  }

  override fun onMessageReceived(message: RemoteMessage) {
    val data = message.data
    when (data["type"]) {
      "chat_message" -> ChatNotifications.show(this, message)
      "presence_ping" -> {
        if (message.priority == RemoteMessage.PRIORITY_HIGH) PresenceService.start(this)
        if (CallStore.isSignedIn(this)) PresenceWorker.enqueue(this, message.priority == RemoteMessage.PRIORITY_HIGH)
      }
      "incoming_session", "admin_call" -> {
        if (!CallStore.isSignedIn(this)) return
        val dispatchId = data["dispatch_id"] ?: return
        val expiresAt = data["expires_at_ms"]?.toLongOrNull() ?: (System.currentTimeMillis() + 30_000L)
        if (expiresAt <= System.currentTimeMillis()) return
        if (appInForeground()) return
        val intent = Intent(this, IncomingCallService::class.java)
          .setAction(IncomingCallService.ACTION_SHOW)
          .putExtra(IncomingCallService.EXTRA_DISPATCH, dispatchId)
          .putExtra(IncomingCallService.EXTRA_MEDIA, data["media"] ?: "audio")
          .putExtra(IncomingCallService.EXTRA_EXPIRES, expiresAt)
          .putExtra(IncomingCallService.EXTRA_TOPIC, data["topic"])
          .putExtra(IncomingCallService.EXTRA_CALLER, data["caller"])
        try { ContextCompat.startForegroundService(this, intent) }
        catch (_: Exception) { IncomingCallService.showFallback(this, intent) }
      }
      "session_closed" -> {
        val dispatchId = data["dispatch_id"] ?: return
        val intent = Intent(this, IncomingCallService::class.java)
          .setAction(IncomingCallService.ACTION_CANCEL)
          .putExtra(IncomingCallService.EXTRA_DISPATCH, dispatchId)
        try { startService(intent) } catch (_: Exception) {}
      }
    }
  }

  private fun appInForeground(): Boolean {
    val info = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(info)
    return info.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }
}
