package app.opurnota.paysms

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Settings + a small offline queue. Only bKash/Nagad/Rocket SMS are ever stored. */
object Store {
  const val DEFAULT_URL = "https://vjtiidrjhlscirhwcufa.supabase.co/functions/v1/pay-ingest"
  private fun p(c: Context) = c.getSharedPreferences("pay", Context.MODE_PRIVATE)
  fun url(c: Context) = p(c).getString("url", DEFAULT_URL)!!
  fun token(c: Context) = p(c).getString("token", "")!!
  fun save(c: Context, url: String, token: String) = p(c).edit().putString("url", url.trim()).putString("token", token.trim()).apply()
  fun status(c: Context) = p(c).getString("status", "এখনো কিছু পাঠানো হয়নি")!!
  fun setStatus(c: Context, s: String) = p(c).edit().putString("status", s).apply()
  fun diag(c: Context) = p(c).getString("diag", "")!!
  fun setDiag(c: Context, s: String) = p(c).edit().putString("diag", s).apply()
  fun lastScan(c: Context) = p(c).getLong("scan", 0L)
  fun setLastScan(c: Context, t: Long) = p(c).edit().putLong("scan", t).apply()

  /** Sender allow-list: ONLY these are read. Never other SMS. */
  fun allowed(from: String?): Boolean {
    val f = (from ?: "").lowercase()
    return f.contains("bkash") || f.contains("nagad") || f.contains("rocket") || f == "16216"
  }
  @Synchronized fun queue(c: Context): JSONArray = JSONArray(p(c).getString("q", "[]"))
  @Synchronized fun push(c: Context, from: String, body: String, at: Long) {
    val q = queue(c)
    q.put(JSONObject().put("from", from).put("body", body).put("at", at))
    p(c).edit().putString("q", q.toString()).apply()
  }
  @Synchronized fun clear(c: Context, n: Int) {
    val q = queue(c); val keep = JSONArray()
    for (i in n until q.length()) keep.put(q.get(i))
    p(c).edit().putString("q", keep.toString()).apply()
  }
  // Server-controlled list of payment-app packages (fallback until the first reply)
  private val DEFAULT_APPS = setOf("com.konasl.nagad", "com.bkash.customerapp", "com.bKash.customerapp", "com.dbbl.mbs.apps.main", "com.dbbl.rocket", "com.dutchbanglabank.nexuspay")
  fun apps(c: Context): Set<String> = p(c).getStringSet("apps", null) ?: DEFAULT_APPS
  fun setApps(c: Context, s: Set<String>) = p(c).edit().putStringSet("apps", s).apply()
  fun latest(c: Context) = p(c).getString("latest", "")!!

  fun apkUrl(c: Context) = p(c).getString("apk", "")!!
  fun setLatest(c: Context, v: String, u: String) = p(c).edit().putString("latest", v).putString("apk", u).apply()
  fun lastOk(c: Context) = p(c).getLong("ok", 0L)
  fun setOk(c: Context) = p(c).edit().putLong("ok", System.currentTimeMillis()).apply()
}
