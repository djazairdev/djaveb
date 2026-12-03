package dev.djaveb.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Process
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.telephony.TelephonyManager

internal data class DebugSmsShellReadiness(
  val isReady: Boolean,
  val status: String,
  val telecomCallState: DebugCallState,
  val telephonyCallState: DebugCallState,
  val subscriptionId: Int?,
)

internal object DebugSmsShellPreflight {
  private const val SHELL_UID = 2000
  private const val SHELL_PACKAGE = "com.android.shell"

  fun check(context: Context, subscriptionId: Int): DebugSmsShellReadiness {
    val telecomCallState = ShizukuSmsDiagnosticPolicy.readTelecomCallState {
      context.getSystemService(TelecomManager::class.java)?.isInCall
    }
    val telephonyCallState = ShizukuSmsDiagnosticPolicy.readTelephonyCallState {
      context.getSystemService(TelephonyManager::class.java)?.callState
    }
    val status = when {
      Process.myUid() != SHELL_UID -> "identity_rejected"
      !hasPermission(context, Manifest.permission.SEND_SMS) -> "sms_permission_denied"
      !hasPermission(context, Manifest.permission.READ_PHONE_STATE) -> "phone_state_permission_denied"
      !ShizukuSmsDiagnosticPolicy.isCallStateSafe(telecomCallState, telephonyCallState) -> "device_busy_or_unknown"
      !isSmsCapable(context) -> "sms_capability_unavailable"
      !ShizukuSmsDiagnosticPolicy.isValidExplicitSubscriptionId(subscriptionId) -> "invalid_subscription_id"
      !isMatchingSmsManager(subscriptionId) -> "sms_manager_subscription_mismatch"
      else -> "ready"
    }
    return DebugSmsShellReadiness(
      status == "ready",
      status,
      telecomCallState,
      telephonyCallState,
      subscriptionId.takeIf { status == "ready" },
    )
  }

  private fun hasPermission(context: Context, permission: String): Boolean = runCatching {
    context.packageManager.checkPermission(permission, SHELL_PACKAGE) == PackageManager.PERMISSION_GRANTED
  }.getOrDefault(false)

  private fun isSmsCapable(context: Context): Boolean = runCatching {
    context.getSystemService(TelephonyManager::class.java)?.isSmsCapable == true
  }.getOrDefault(false)

  private fun isMatchingSmsManager(subscriptionId: Int): Boolean = runCatching {
    SmsManager.getSmsManagerForSubscriptionId(subscriptionId).subscriptionId == subscriptionId
  }.getOrDefault(false)
}
