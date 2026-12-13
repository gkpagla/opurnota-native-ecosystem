package app.opurnota.call

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/** Phone-style ringing: the phone's own ringtone, looping, plus vibration. Follows silent/vibrate mode. */
object Ringer {
  private var ringtone: Ringtone? = null
  private var vibrator: Vibrator? = null

  @Synchronized
  fun start(context: Context) {
    stop()
    val app = context.applicationContext
    val audio = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val mode = audio.ringerMode
    if (mode != AudioManager.RINGER_MODE_SILENT) {
      vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (app.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        app.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
      }
      vibrator?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 900, 700), 0))
    }
    if (mode == AudioManager.RINGER_MODE_NORMAL) {
      val uri = RingtoneManager.getActualDefaultRingtoneUri(app, RingtoneManager.TYPE_RINGTONE)
        ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      ringtone = RingtoneManager.getRingtone(app, uri)?.apply {
        audioAttributes = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
        play()
      }
    }
  }

  @Synchronized
  fun stop() {
    try { ringtone?.stop() } catch (_: Exception) {}
    try { vibrator?.cancel() } catch (_: Exception) {}
    ringtone = null
    vibrator = null
  }
}
