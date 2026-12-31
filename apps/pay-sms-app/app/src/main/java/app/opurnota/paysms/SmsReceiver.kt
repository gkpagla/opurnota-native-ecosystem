package app.opurnota.paysms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    val msgs = Telephony.Sms.Intents.getMessagesFromIntent(i) ?: return
    val from = msgs.firstOrNull()?.originatingAddress
    if (!Store.allowed(from)) return                      // never keep other SMS
    val body = msgs.joinToString("") { it.messageBody ?: "" }
    Store.push(c, from ?: "", body, msgs.first().timestampMillis)
    val pending = goAsync()
    Thread { try { Api.flush(c) } finally { pending.finish() } }.start()
    SyncService.start(c)
  }
}
