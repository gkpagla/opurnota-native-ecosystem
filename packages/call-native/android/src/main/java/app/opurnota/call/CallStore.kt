package app.opurnota.call

import android.content.Context
import android.content.SharedPreferences

/** Small persisted state shared by the FCM service, the ringing service, the lock-screen activity and JS. */
object CallStore {
  private const val FILE = "opurnota_call"

  private fun prefs(context: Context): SharedPreferences =
    context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  /** Pushes ring only while a listener is signed in on this phone. */
  fun isSignedIn(context: Context) = prefs(context).getBoolean("signed_in", false)
  fun setSignedIn(context: Context, value: Boolean) = prefs(context).edit().putBoolean("signed_in", value).apply()

  fun pendingToken(context: Context): String? = prefs(context).getString("pending_token", null)
  fun setPendingToken(context: Context, token: String?) = prefs(context).edit().putString("pending_token", token).apply()

  /** Answer or decline tapped outside the app, waiting for JS to act on it. */
  fun setPendingAction(context: Context, dispatchId: String, action: String) {
    prefs(context).edit()
      .putString("action_dispatch", dispatchId)
      .putString("action_kind", action)
      .putLong("action_at", System.currentTimeMillis())
      .apply()
  }

  fun takePendingAction(context: Context): Map<String, Any>? {
    val p = prefs(context)
    val id = p.getString("action_dispatch", null) ?: return null
    val kind = p.getString("action_kind", null) ?: return null
    val at = p.getLong("action_at", 0L)
    p.edit().remove("action_dispatch").remove("action_kind").remove("action_at").apply()
    // An answer older than 60 s is stale: the request has expired on the server anyway.
    if (System.currentTimeMillis() - at > 60_000L) return null
    return mapOf("dispatchId" to id, "action" to kind, "at" to at.toDouble())
  }

  /** The app may show over the lock screen until this time (set when a session is answered there). */
  fun setOverLockUntil(context: Context, until: Long) = prefs(context).edit().putLong("over_lock_until", until).apply()
  fun overLockUntil(context: Context) = prefs(context).getLong("over_lock_until", 0L)
}
