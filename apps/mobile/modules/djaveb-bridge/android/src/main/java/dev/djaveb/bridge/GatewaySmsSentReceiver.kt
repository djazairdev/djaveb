package dev.djaveb.bridge

import android.content.BroadcastReceiver
import android.app.Activity
import android.content.Context
import android.content.Intent

internal class GatewaySmsSentReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != ACTION_SMS_SENT) return
    val jobId = intent.getStringExtra(EXTRA_JOB_ID)?.takeIf(GatewaySmsPolicy::isValidJobId) ?: return
    val result = GatewaySmsPolicy.callbackReceipt(resultCode, Activity.RESULT_OK)
    val ledger = GatewayJobLedger(context)
    if (ledger.recordCallback(jobId, result)) ManagedGatewayService.requestReceiptSync()
    ledger.close()
  }

  companion object {
    const val ACTION_SMS_SENT = "dev.djaveb.bridge.gateway.SMS_SENT"
    const val EXTRA_JOB_ID = "jobId"
  }
}
