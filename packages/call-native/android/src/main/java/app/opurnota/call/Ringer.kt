package app.opurnota.call

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.net.Uri

/** Original bundled ringtone, looping on every supported Android version. Respects silent/vibrate. */
object Ringer {
  private var ringtone: MediaPlayer? = null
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
      val uri = Uri.parse("android.resource://${app.packageName}/${R.raw.opurnota_ring}")
      val player = MediaPlayer()
      ringtone = player
      try { player.apply {
        setAudioAttributes(AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build())
        setDataSource(app, uri)
        isLooping = true
        prepare()
        start()
      } } catch (_: Exception) { ringtone?.release(); ringtone = null }
    }
  }

  @Synchronized
  fun stop() {
    try { ringtone?.stop() } catch (_: Exception) {}
    try { ringtone?.release() } catch (_: Exception) {}
    try { vibrator?.cancel() } catch (_: Exception) {}
    ringtone = null
    vibrator = null
  }
}
