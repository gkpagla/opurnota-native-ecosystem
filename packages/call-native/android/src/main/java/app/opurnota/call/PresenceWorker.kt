package app.opurnota.call

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.work.*
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Shared, encrypted auth storage: JS and the closed-app worker use the SAME rotated session.
 * No plaintext refresh token, no second Supabase session, no logged credentials. */
object PresenceAuth {
  @Volatile var foreground = false
  private const val ALIAS = "opurnota_presence_auth_v1"
  private fun prefs(c: Context) = c.getSharedPreferences("opurnota_presence_auth", Context.MODE_PRIVATE)
  private fun key(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setUserAuthenticationRequired(false).build())
    }.generateKey()
  }
  @Synchronized fun get(c: Context, name: String): String? {
    val raw = prefs(c).getString("auth:$name", null) ?: return null
    val bytes = Base64.decode(raw, Base64.NO_WRAP)
    return Cipher.getInstance("AES/GCM/NoPadding").run {
      init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
      String(doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
    }
  }
  @Synchronized fun put(c: Context, name: String, value: String) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
    val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
    val edit = prefs(c).edit().putString("auth:$name", Base64.encodeToString(cipher.iv + encrypted, Base64.NO_WRAP))
    val json = runCatching { JSONObject(value) }.getOrNull()
    if (json?.has("access_token") == true && json.has("refresh_token")) edit.putString("session_key", name)
    check(edit.commit()) { "Auth storage unavailable" }
  }
  @Synchronized fun remove(c: Context, name: String) {
    val edit = prefs(c).edit().remove("auth:$name")
    if (prefs(c).getString("session_key", null) == name) edit.remove("session_key")
    check(edit.commit()) { "Auth storage unavailable" }
  }
  @Synchronized fun configure(c: Context, url: String, apiKey: String) {
    require(URL(url).protocol == "https")
    prefs(c).edit().putString("url", url.trimEnd('/')).putString("api_key", apiKey).apply()
  }
  @Synchronized fun clearSession(c: Context) {
    prefs(c).getString("session_key", null)?.let { remove(c, it) }
  }
  private fun post(url: String, apiKey: String, bearer: String?, body: String): Pair<Int, String> {
    val conn = URL(url).openConnection() as HttpURLConnection
    try {
      conn.requestMethod = "POST"
      conn.connectTimeout = 8000; conn.readTimeout = 8000
      conn.setRequestProperty("Content-Type", "application/json")
      conn.setRequestProperty("apikey", apiKey)
      if (bearer != null) conn.setRequestProperty("Authorization", "Bearer $bearer")
      conn.doOutput = true
      conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
      val code = conn.responseCode
      val stream = if (code in 200..299) conn.inputStream else conn.errorStream
      return code to (stream?.bufferedReader()?.use { it.readText() } ?: "")
    } finally { conn.disconnect() }
  }
  /** Keeps a connected call alive while JS timers are paused (screen locked / app in background).
   * Calls the same cash_confirm_call the app calls; billing and the stop time stay decided by the server. */
  @Synchronized fun confirmCall(c: Context, callId: String): Boolean {
    val p = prefs(c)
    val name = p.getString("session_key", null) ?: return false
    val session = get(c, name)?.let { JSONObject(it) } ?: return false
    val url = p.getString("url", null) ?: return false
    val apiKey = p.getString("api_key", null) ?: return false
    fun refresh(): Boolean {
      val (code, text) = post("$url/auth/v1/token?grant_type=refresh_token", apiKey, null,
        JSONObject().put("refresh_token", session.getString("refresh_token")).toString())
      if (code !in 200..299) return false
      val updated = JSONObject(text)
      updated.put("expires_at", System.currentTimeMillis() / 1000 + updated.optLong("expires_in", 3600))
      updated.keys().forEach { k -> session.put(k, updated.get(k)) }
      put(c, name, session.toString())
      return true
    }
    if (session.optLong("expires_at") < System.currentTimeMillis() / 1000 + 60 && !refresh()) return false
    val body = JSONObject().put("p_call", callId).toString()
    var code = post("$url/rest/v1/rpc/cash_confirm_call", apiKey, session.getString("access_token"), body).first
    if (code == 401 && refresh()) code = post("$url/rest/v1/rpc/cash_confirm_call", apiKey, session.getString("access_token"), body).first
    return code in 200..299
  }
  /** Serialized with JS reads/writes, so foreground recovery sees the latest refresh token.
   * Never writes public.presence: Listener availability remains a manual switch. */
  @Synchronized fun ack(c: Context, declineDispatch: String? = null, allowForeground: Boolean = false): Boolean {
    if ((foreground && !allowForeground && declineDispatch == null) || !CallStore.isSignedIn(c)) return true
    val p = prefs(c)
    val name = p.getString("session_key", null) ?: return true
    val session = get(c, name)?.let { JSONObject(it) } ?: return true
    val url = p.getString("url", null) ?: return true
    val apiKey = p.getString("api_key", null) ?: return true
    fun refresh(): Boolean {
      val (code, text) = post("$url/auth/v1/token?grant_type=refresh_token", apiKey, null,
        JSONObject().put("refresh_token", session.getString("refresh_token")).toString())
      if (code !in 200..299) return false
      val updated = JSONObject(text)
      updated.put("expires_at", System.currentTimeMillis() / 1000 + updated.optLong("expires_in", 3600))
      updated.keys().forEach { k -> session.put(k, updated.get(k)) }
      put(c, name, session.toString())
      return true
    }
    val needsRefresh = session.optLong("expires_at") < System.currentTimeMillis() / 1000 + 60
    // While JS is active it owns refresh. Avoid a second native refresh racing Supabase's
    // foreground auto-refresh. JS's foreground ack also reads this same encrypted storage.
    if (needsRefresh && foreground) return false
    if (needsRefresh && !refresh()) return false
    val token = CallStore.pendingToken(c) ?: return true
    val rpc = if (declineDispatch == null) "native_presence_ack" else "cash_answer_call"
    val body = if (declineDispatch == null) JSONObject().put("p_token", token).toString()
      else JSONObject().put("p_dispatch", declineDispatch).put("p_accept", false).toString()
    if (!CallStore.isSignedIn(c)) return true
    var code = post("$url/rest/v1/rpc/$rpc", apiKey, session.getString("access_token"), body).first
    if (code == 401 && !foreground && CallStore.isSignedIn(c) && refresh()) code = post("$url/rest/v1/rpc/$rpc", apiKey, session.getString("access_token"), body).first
    return code in 200..299
  }
}

class PresenceWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result = try {
    if (inputData.getString("decline_dispatch") == null) PresenceService.start(applicationContext)
    if (PresenceAuth.ack(applicationContext, inputData.getString("decline_dispatch"))) Result.success()
    else if (runAttemptCount < 2) Result.retry() else Result.failure()
  } catch (_: Exception) { if (runAttemptCount < 2) Result.retry() else Result.failure() }

  companion object {
    fun enqueue(context: Context, highPriority: Boolean, declineDispatch: String? = null) {
      val builder = OneTimeWorkRequestBuilder<PresenceWorker>()
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      if (declineDispatch != null) builder.setInputData(workDataOf("decline_dispatch" to declineDispatch))
      // Before Android 12 expedited work requires a foreground notification, which a silent
      // presence ping must never post. Ordinary WorkManager work is silent on those versions.
      if (highPriority && Build.VERSION.SDK_INT >= 31) builder.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
      WorkManager.getInstance(context).enqueueUniqueWork(declineDispatch?.let { "decline_$it" } ?: "presence_ack", ExistingWorkPolicy.KEEP, builder.build())
    }
  }
}
