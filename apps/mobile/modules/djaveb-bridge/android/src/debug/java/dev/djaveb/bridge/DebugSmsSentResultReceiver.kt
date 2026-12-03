package dev.djaveb.bridge

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

internal class DebugSmsSentResultReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val preferencesName = preferencesForAction(intent.action) ?: return
    val status = ShizukuSmsDiagnosticPolicy.sentResult(resultCode, Activity.RESULT_OK)
    DebugSmsOneShotSender.recordSentCallback(
      context.getSharedPreferences(preferencesName, Context.MODE_PRIVATE),
      status,
      resultCode,
    )
  }

  companion object {
    const val ACTION_SMS_SENT = "dev.djaveb.bridge.debug.ACTION_SMS_SENT_V4"
    const val ACTION_APP_SMS_SENT = "dev.djaveb.bridge.debug.ACTION_APP_SMS_SENT"
    const val PREFERENCES_NAME = "debug_sms_diagnostic"
    const val APP_PREFERENCES_NAME = "debug_app_sms_diagnostic"
    const val ATTEMPTED_KEY = "attempted"
    const val STATUS_KEY = "status"
    const val RESULT_CODE_KEY = "result_code"

    fun preferencesForAction(action: String?): String? = when (action) {
      ACTION_SMS_SENT -> PREFERENCES_NAME
      ACTION_APP_SMS_SENT -> APP_PREFERENCES_NAME
      else -> null
    }
  }
}
