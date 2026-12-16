package app.opurnota.call

import android.content.Intent

/** Firebase's system notification delivers its data extras to the launcher on cold/warm taps.
 * The target is consumed only after authentication and the app lock have completed. */
object NotificationTargets {
  private var pending: Map<String, String>? = null
  @Synchronized fun capture(intent: Intent?): Map<String, String>? {
    val type = intent?.getStringExtra("type") ?: return null
    if (type !in listOf("chat_message", "incoming_session", "missed_session")) return null
    val target = mutableMapOf("type" to type)
    for (key in listOf("conversation_id", "dispatch_id")) intent.getStringExtra(key)?.let { target[key] = it }
    intent.removeExtra("type"); intent.removeExtra("conversation_id"); intent.removeExtra("dispatch_id")
    pending = target
    return target
  }
  @Synchronized fun take(): Map<String, String>? = pending.also { pending = null }
  @Synchronized fun clear() { pending = null }
}
