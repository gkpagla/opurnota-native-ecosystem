package app.opurnota.paysms

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat

/** Keeps the phone alive: every 5 min a tiny health ping, retries the queue, rescans the inbox every 30 min. */
class SyncService : Service() {
  @Volatile private var running = false
  override fun onBind(i: Intent?): IBinder? = null
  override fun onStartCommand(i: Intent?, f: Int, id: Int): Int {
    val n = Notify.keep(this)
    if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(1, n)
    if (!running) { running = true; Thread { loop() }.start() }
    return START_STICKY
  }
  private fun loop() {
    var tick = 0; var waiting = 0
    while (running) {
      try {
        if (waiting > 0 || tick % 6 == 0) rescan()
        Api.flush(this); val w = maxOf(Api.ping(this), 0)
        if (w > waiting) Notify.show(this, "🔔 নতুন ট্রানজেকশন আইডি জমা", "$w জন SMS-এর অপেক্ষায়। ইনবক্স দেখা হচ্ছে।", 3)
        waiting = w
        getSystemService(android.app.NotificationManager::class.java).notify(1, Notify.keep(this))
      } catch (_: Exception) {}
      tick++
      try { Thread.sleep(if (waiting > 0) 30_000L else 300_000L) } catch (_: InterruptedException) {}
    }
  }
  /** Catch-up: last 24 h of the allowed senders. The server ignores anything it already has. */
  private fun rescan() {
    if (ContextCompat.checkSelfPermission(this, android.Manifest.permission.READ_SMS) != 0) { Store.setDiag(this, "⚠ SMS পড়ার অনুমতি নেই"); return }
    val since = maxOf(Store.lastScan(this), System.currentTimeMillis() - 86_400_000L)
    val cur = contentResolver.query(Uri.parse("content://sms/inbox"), arrayOf("address", "body", "date"), "date > ?", arrayOf(since.toString()), "date ASC") ?: return
    var last = since
    cur.use { while (it.moveToNext()) { val a = it.getString(0); if (Store.allowed(a)) { Store.push(this, a ?: "", it.getString(1) ?: "", it.getLong(2)); last = maxOf(last, it.getLong(2)) } } }
    Store.setLastScan(this, last)
    Store.setDiag(this, "ইনবক্স দেখা হয়েছে: " + java.text.SimpleDateFormat("hh:mm a").format(java.util.Date()) + " · bKash/Nagad/Rocket SMS: " + Store.queue(this).length() + " টি পাঠানোর অপেক্ষায়")
  }
  override fun onDestroy() { running = false; super.onDestroy() }
  companion object { fun start(c: Context) { try { ContextCompat.startForegroundService(c, Intent(c, SyncService::class.java)) } catch (_: Exception) {} } }
}
