package com.vkstech.cashly

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import java.util.concurrent.Executors

class SmsCaptureReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val app = context.applicationContext
        val capture = SmsTrackingStore.capture(app) ?: return
        val delivery = goAsync()
        executor.execute {
            try {
                val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent)
                if (parts.isNotEmpty()) {
                    val first = parts.first()
                    SmsTrackingStore.enqueueIfActive(app, capture, parts.joinToString("") { it.messageBody.orEmpty() },
                        first.originatingAddress.orEmpty(), first.timestampMillis)
                }
            } catch (_: Exception) {
                // The permission-gated inbox reconciliation can recover missed messages.
            } finally {
                delivery.finish()
            }
        }
    }

    companion object { private val executor = Executors.newSingleThreadExecutor() }
}
