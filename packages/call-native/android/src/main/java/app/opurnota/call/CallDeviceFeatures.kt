package app.opurnota.call

import android.app.Activity
import android.content.Context
import android.os.PowerManager
import android.view.WindowManager

/** Screen security and earpiece-only proximity. Agora remains the sole audio router. */
object CallDeviceFeatures {
  private val captureOwners = mutableSetOf<String>()
  private var proximity: PowerManager.WakeLock? = null
  @Synchronized fun capture(activity: Activity, owner: String, blocked: Boolean) {
    if (blocked) captureOwners.add(owner) else captureOwners.remove(owner)
    applyCapture(activity)
  }
  @Synchronized fun applyCapture(activity: Activity) {
    if (captureOwners.isNotEmpty()) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
  }
  @Synchronized fun setProximity(c: Context, enabled: Boolean) {
    if (!enabled) { releaseProximity(); return }
    val pm = c.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (!pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return
    if (proximity == null) proximity = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "${c.packageName}:earpiece").apply { setReferenceCounted(false) }
    if (proximity?.isHeld != true) proximity?.acquire()
  }
  @Synchronized fun releaseProximity() {
    proximity?.let { if (it.isHeld) it.release() }
    proximity = null
  }
}
