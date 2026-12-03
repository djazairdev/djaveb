package dev.djaveb.bridge

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences

internal object DebugSmsDiagnosticPresentation {
  fun sentIntent(
    context: Context,
    requestCode: Int,
    action: String = DebugSmsSentResultReceiver.ACTION_SMS_SENT,
  ): PendingIntent = PendingIntent.getBroadcast(
    context,
    requestCode,
    Intent(context, DebugSmsSentResultReceiver::class.java).setAction(action),
    PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE,
  )

  fun failedStatus(context: Context, preferences: SharedPreferences): String =
    if (preferences.contains(DebugSmsSentResultReceiver.RESULT_CODE_KEY)) {
      context.getString(
        R.string.debug_sms_diagnostic_status_failed_result_code,
        preferences.getInt(DebugSmsSentResultReceiver.RESULT_CODE_KEY, Int.MIN_VALUE),
      )
    } else {
      context.getString(R.string.debug_sms_diagnostic_status_failed)
    }
}
