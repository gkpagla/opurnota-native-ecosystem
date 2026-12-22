package app.opurnota.call

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.RemoteMessage

/** Background notifications remain rendered by Firebase; this handles foreground delivery too. */
object ChatNotifications {
  fun show(c: Context, message: RemoteMessage) {
    if (!CallStore.isSignedIn(c)) return
    val conversation = message.data["conversation_id"] ?: return
    val admin = message.data["admin"] == "1"
    val title = message.notification?.title ?: message.data["title"]
    val text = message.notification?.body ?: message.data["body"]
    // Admin push: title is generic, the person's name (or the amount for money requests) is in body.
    // Money requests (conversation "cash") never raise a chat head; the notification opens the টাকা tab.
    if (admin && conversation != "cash" && !PresenceAuth.foreground) ChatHeadService.show(c, conversation, text ?: "")
    val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.createNotificationChannel(NotificationChannel("opurnota_chat_v1", "বার্তা", NotificationManager.IMPORTANCE_HIGH).apply {
      enableVibration(true)
    })
    val launch = c.packageManager.getLaunchIntentForPackage(c.packageName) ?: return
    launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      .putExtra("type", "chat_message").putExtra("conversation_id", conversation)
    val pi = PendingIntent.getActivity(c, conversation.hashCode(), launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val n = NotificationCompat.Builder(c, "opurnota_chat_v1").setSmallIcon(R.drawable.ic_opurnota_notification)
      .setContentTitle(title ?: "নতুন বার্তা")
      .setContentText(text ?: "আপনাকে বার্তা পাঠানো হয়েছে")
      .setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true).setContentIntent(pi).build()
    nm.notify(conversation.hashCode(), n)
  }
}
