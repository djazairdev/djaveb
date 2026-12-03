package dev.djaveb.bridge

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import android.telephony.SmsManager
import android.telephony.TelephonyManager
import androidx.annotation.StringRes

internal sealed interface DebugAppSmsReadiness {
  data class Ready(val manager: SmsManager) : DebugAppSmsReadiness
  data class Blocked(@StringRes val reason: Int) : DebugAppSmsReadiness
}

internal object DebugAppSmsTransport {
  fun missingPermissions(context: Context): List<String> =
    listOf(Manifest.permission.READ_PHONE_STATE, Manifest.permission.SEND_SMS)
      .filter { context.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }

  fun prepare(context: Context): DebugAppSmsReadiness = try {
    checkReadiness(context)
  } catch (_: RuntimeException) {
    DebugAppSmsReadiness.Blocked(R.string.debug_app_sms_manager_unavailable)
  }

  fun sendOnce(
    context: Context,
    preferences: SharedPreferences,
    input: String,
    sentIntent: PendingIntent,
  ): DebugSmsSubmissionState {
    val recipient = ShizukuSmsDiagnosticPolicy.normalizeRecipient(input)
      ?: return DebugSmsSubmissionState.BLOCKED
    val readiness = prepare(context) as? DebugAppSmsReadiness.Ready ?: return DebugSmsSubmissionState.BLOCKED
    if (!DebugSmsOneShotSender.reserve(preferences)) return DebugSmsSubmissionState.ATTEMPT_USED
    val response = try {
      readiness.manager.sendTextMessage(
        recipient,
        null,
        context.getString(R.string.debug_app_sms_test_message),
        sentIntent,
        null,
      )
      "submitted"
    } catch (exception: RuntimeException) {
      ShizukuSmsDiagnosticPolicy.sendExceptionStatus(exception)
    }
    return DebugSmsOneShotSender.recordSubmission(preferences, response)
  }

  private fun checkReadiness(context: Context): DebugAppSmsReadiness {
    if (Process.myUid() != context.applicationInfo.uid || Process.myUid() == ShizukuSmsDiagnosticPolicy.SHELL_UID) {
      return DebugAppSmsReadiness.Blocked(R.string.debug_app_sms_manager_unavailable)
    }
    if (missingPermissions(context).isNotEmpty()) {
      return DebugAppSmsReadiness.Blocked(R.string.debug_app_sms_permissions_required)
    }
    val appProbe = DebugSmsComparisonProbe.inspect(context)
    val verifiedId = appProbe.getInt("probe.appSubscriptionId", -1)
    if (!appProbe.getBoolean("probe.appReady") || !ShizukuSmsDiagnosticPolicy.isValidExplicitSubscriptionId(verifiedId)) {
      return DebugAppSmsReadiness.Blocked(R.string.debug_app_sms_sim_unverified)
    }
    if (context.getSystemService(TelephonyManager::class.java)?.isSmsCapable != true) {
      return DebugAppSmsReadiness.Blocked(R.string.debug_app_sms_manager_unavailable)
    }
    val manager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      context.getSystemService(SmsManager::class.java)?.createForSubscriptionId(verifiedId)
    } else {
      SmsManager.getSmsManagerForSubscriptionId(verifiedId)
    }
    if (manager == null || !ShizukuSmsDiagnosticPolicy.matchesExplicitSmsSubscription(verifiedId, manager.subscriptionId)) {
      return DebugAppSmsReadiness.Blocked(R.string.debug_app_sms_manager_unavailable)
    }
    return DebugAppSmsReadiness.Ready(manager)
  }
}
