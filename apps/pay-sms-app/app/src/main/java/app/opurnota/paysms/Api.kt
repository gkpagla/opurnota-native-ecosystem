package app.opurnota.paysms

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object Api {
  /** Returns server JSON or null on any failure (caller keeps the queue and retries). */
  fun post(c: Context, body: JSONObject): JSONObject? = try {
    val t = Store.token(c); if (t.length < 20) null else {
      val con = URL(Store.url(c)).openConnection() as HttpURLConnection
      con.requestMethod = "POST"; con.connectTimeout = 15000; con.readTimeout = 20000; con.doOutput = true
      con.setRequestProperty("content-type", "application/json"); con.setRequestProperty("x-device-token", t)
      con.outputStream.use { it.write(body.toString().toByteArray()) }
      if (con.responseCode in 200..299) JSONObject(con.inputStream.bufferedReader().readText()) else null
    }
  } catch (e: Exception) { null }

  /** Send everything queued (oldest first). Safe to call often: server ignores duplicates. */
  @Synchronized fun flush(c: Context): Boolean {
    val q = Store.queue(c)
    if (q.length() == 0) return true
    val n = minOf(q.length(), 50)
    val items = org.json.JSONArray(); for (i in 0 until n) items.put(q.get(i))
    val r = post(c, JSONObject().put("action", "sms").put("items", items)) ?: return false
    Store.clear(c, n)
    Store.setStatus(c, "শেষ পাঠানো: " + java.text.SimpleDateFormat("dd/MM hh:mm a").format(java.util.Date()) + " · ${r.optInt("parsed")}টি পড়া, ${r.optInt("credited")}টি যোগ")
    if (r.optInt("credited") > 0) Notify.show(c, "✅ টাকা যোগ হয়েছে", "${r.optInt("credited")}টি পেমেন্ট ইউজারের ওয়ালেটে যোগ হয়েছে", 2)
    return q.length() <= n || flush(c)
  }
  /** Returns number of users waiting for an SMS (-1 = failed). Used to check faster only while someone waits. */
  fun ping(c: Context): Int = post(c, JSONObject().put("action", "ping"))?.optInt("waiting", 0) ?: -1
}
