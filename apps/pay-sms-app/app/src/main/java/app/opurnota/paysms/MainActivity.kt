package app.opurnota.paysms

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.Gravity
import android.widget.*

/** One simple screen: paste the device code, allow SMS, press Test. No other features. */
class MainActivity : Activity() {
  override fun onCreate(b: Bundle?) {
    super.onCreate(b)
    val pad = (16 * resources.displayMetrics.density).toInt()
    val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad * 2, pad, pad) }
    fun text(s: String, size: Float = 15f, bold: Boolean = false) = TextView(this).apply { text = s; textSize = size; if (bold) setTypeface(null, android.graphics.Typeface.BOLD); setPadding(0, pad / 2, 0, pad / 4) }
    col.addView(text("Opurnota SMS রিসিভার", 22f, true))
    col.addView(text("শুধু বিকাশ, নগদ ও রকেটের SMS সার্ভারে যায়। অন্য কোনো SMS পড়া হয় না।", 13f))
    val code = EditText(this).apply { hint = "ফোনের কোড (অ্যাডমিন পেজ থেকে)"; setText(Store.token(this@MainActivity)); setSingleLine() }
    val url = EditText(this).apply { setText(Store.url(this@MainActivity)); setSingleLine(); textSize = 12f }
    col.addView(code); col.addView(url)
    val status = text(Store.diag(this) + "\n" + Store.status(this), 14f)
    val perm = text("", 14f, true)
    val notif = text("", 14f, true)
    val newv = text("", 13f)
    fun mk(label: String, f: () -> Unit) = Button(this).apply { text = label; setOnClickListener { f() } }
    col.addView(mk("সেভ করে চালু করুন") {
      Store.save(this, url.text.toString(), code.text.toString())
      val perms = mutableListOf(Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS)
      if (Build.VERSION.SDK_INT >= 33) perms.add(Manifest.permission.POST_NOTIFICATIONS)
      requestPermissions(perms.toTypedArray(), 1)
      SyncService.start(this); Toast.makeText(this, "চালু হয়েছে", Toast.LENGTH_SHORT).show()
    })
    col.addView(mk("ব্যাটারি সেভার বন্ধ করুন (জরুরি)") {
      val pm = getSystemService(PowerManager::class.java)
      if (!pm.isIgnoringBatteryOptimizations(packageName)) startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
    })
    col.addView(mk("টেস্ট করুন") {
      Thread { val ok = Api.ping(this) >= 0; runOnUiThread { Toast.makeText(this, if (ok) "✅ সার্ভারের সাথে যুক্ত" else "❌ যুক্ত হয়নি: কোড বা ইন্টারনেট দেখুন", Toast.LENGTH_LONG).show() } }.start()
    })
    col.addView(newv); col.addView(perm); col.addView(notif); col.addView(status)
    fun refresh() {
      val ok = checkSelfPermission(Manifest.permission.READ_SMS) == 0 && checkSelfPermission(Manifest.permission.RECEIVE_SMS) == 0
      perm.text = if (ok) "✅ SMS অনুমতি আছে" else "⚠ SMS অনুমতি বন্ধ আছে — SMS পড়া যাবে না, টাকা অটো যোগ হবে না।\nঠিক করতে: নিচের বোতাম → অনুমতি → SMS = Allow। না পেলে: অ্যাপের ৩ ডট (⋮) → \"Allow restricted settings\" চাপুন, তারপর আবার অনুমতি দিন।"
      val nl = android.provider.Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: ""
      notif.text = if (nl.contains(packageName)) "✅ নগদ নোটিফিকেশন পড়ার অনুমতি আছে" else "⚠ নগদ নোটিফিকেশন পড়ার অনুমতি বন্ধ — নিচের বোতাম চেপে \"Opurnota SMS\" চালু করুন। বন্ধ থাকলে নগদে দেরি হবে (SMS আসা পর্যন্ত)।"
      val lv = Store.latest(this); if (lv.isNotEmpty() && lv != Api.version(this)) newv.text = "🆕 নতুন ভার্সন $lv পাওয়া গেছে (এটি ${Api.version(this)}) — অ্যাডমিনের কাছ থেকে নতুন APK নিন।" else newv.text = "ভার্সন ${Api.version(this)}"
      status.text = Store.diag(this) + "\n" + Store.status(this)
    }
    col.addView(mk("অ্যাপের অনুমতি খুলুন (SMS = Allow)") { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) })
    col.addView(mk("নগদ নোটিফিকেশন অনুমতি (চালু করুন)") {
      try { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) } catch (e: Exception) { startActivity(Intent(Settings.ACTION_SETTINGS)) }
      Toast.makeText(this, "না খুললে বা ধূসর থাকলে: অ্যাপের অনুমতি খুলুন → ⋮ → Allow restricted settings", Toast.LENGTH_LONG).show()
    })
    refresh()
    window.decorView.postDelayed(object : Runnable { override fun run() { refresh(); window.decorView.postDelayed(this, 3000) } }, 3000)
    setContentView(ScrollView(this).apply { addView(col) })
    if (Store.token(this).length >= 20) SyncService.start(this)
  }
}
