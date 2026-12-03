package dev.djaveb.bridge

import android.app.PendingIntent
import android.content.Context
import android.os.Binder
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.telephony.SmsManager
import androidx.annotation.Keep
import java.util.concurrent.atomic.AtomicBoolean

@Keep
internal class DebugSmsUserService : IDebugSmsUserService.Stub {
  private val context: Context?
  private val sendAttempted = AtomicBoolean(false)

  @Keep
  constructor(context: Context) : super() {
    this.context = context
  }

  constructor() : super() {
    context = null
  }

  override fun inspect(): Bundle {
    val serviceContext = context ?: return statusBundle("service_context_unavailable")
    val callingUid = callingUidOrNull() ?: return statusBundle("sender_rejected")
    if (!isInstalledAppCaller(callingUid, serviceContext)) return statusBundle("sender_rejected")
    val identityToken = Binder.clearCallingIdentity()
    return try {
      Bundle().apply {
        putInt("uid", Process.myUid())
        putBundle("comparison", DebugSmsComparisonProbe.inspectBundle(serviceContext, Process.myUid()))
      }
    } catch (_: RuntimeException) {
      statusBundle("probe_unavailable")
    } finally {
      Binder.restoreCallingIdentity(identityToken)
    }
  }

  override fun prepare(subscriptionId: Int, sentIntent: PendingIntent): Bundle {
    val serviceContext = context ?: return statusBundle("service_context_unavailable")
    val callingUid = callingUidOrNull() ?: return statusBundle("sender_rejected")
    if (!isAuthorizedCaller(callingUid, sentIntent, serviceContext)) {
      return statusBundle("sender_rejected")
    }
    val identityToken = Binder.clearCallingIdentity()
    return try {
      val readiness = DebugSmsShellPreflight.check(serviceContext, subscriptionId)
      val serviceRead = if (readiness.isReady && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        DebugSmsTransportDiagnostic.serviceRead {
          SmsManager.getSmsManagerForSubscriptionId(subscriptionId).smsCapacityOnIcc
        }
      } else {
        "unknown"
      }
      val isSmsServiceBroken = DebugSmsTransportDiagnostic.isServiceLookupBroken(serviceRead)
      Bundle().apply {
        putBoolean("isReady", readiness.isReady && !isSmsServiceBroken)
        putString("status", if (isSmsServiceBroken) "sms_service_lookup_unavailable" else readiness.status)
        putString(DebugSmsTransportDiagnostic.SERVICE_READ_KEY, serviceRead)
        putString("telecomCallState", readiness.telecomCallState.name.lowercase())
        putString("telephonyCallState", readiness.telephonyCallState.name.lowercase())
        readiness.subscriptionId?.let { putInt("subscriptionId", it) }
      }
    } catch (_: RuntimeException) {
      statusBundle("preflight_unavailable")
    } finally {
      Binder.restoreCallingIdentity(identityToken)
    }
  }

  override fun sendOneSms(recipient: String, subscriptionId: Int, sentIntent: PendingIntent): String {
    val serviceContext = context ?: return "send_rejected"
    val callingUid = callingUidOrNull() ?: return "send_rejected"
    if (!isAuthorizedCaller(callingUid, sentIntent, serviceContext)) return "send_rejected"
    val destination = ShizukuSmsDiagnosticPolicy.normalizeRecipient(recipient) ?: return "send_rejected"
    val identityToken = Binder.clearCallingIdentity()
    return try {
      val readiness = runCatching { DebugSmsShellPreflight.check(serviceContext, subscriptionId) }.getOrNull()
        ?: return "send_rejected"
      if (!readiness.isReady) return "send_rejected"
      if (!sendAttempted.compareAndSet(false, true)) return "duplicate_attempt"
      val smsManager = runCatching { SmsManager.getSmsManagerForSubscriptionId(subscriptionId) }.getOrNull()
        ?: return "send_rejected"
      if (runCatching { smsManager.subscriptionId }.getOrNull() != subscriptionId) return "send_rejected"
      try {
        smsManager.sendTextMessage(destination, null, TEST_MESSAGE, sentIntent, null)
        "submitted"
      } catch (exception: RuntimeException) {
        ShizukuSmsDiagnosticPolicy.sendExceptionStatus(exception)
      }
    } finally {
      Binder.restoreCallingIdentity(identityToken)
    }
  }

  override fun destroy() {
    val callerUid = callingUidOrNull() ?: return
    val serviceContext = context
    if (callerUid == Process.myUid() || serviceContext?.let { isInstalledAppCaller(callerUid, it) } == true) {
      System.exit(0)
    }
  }

  private fun callingUidOrNull(): Int? = runCatching {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Binder.getCallingUidOrThrow() else Binder.getCallingUid()
  }.getOrNull()

  private fun isInstalledAppCaller(callerUid: Int, serviceContext: Context): Boolean {
    val installedAppUid = installedAppUid(serviceContext) ?: return false
    return ShizukuSmsDiagnosticPolicy.isTrustedAppCaller(Process.myUid(), callerUid, installedAppUid)
  }

  private fun isAuthorizedCaller(
    callerUid: Int,
    sentIntent: PendingIntent,
    serviceContext: Context,
  ): Boolean {
    val installedAppUid = installedAppUid(serviceContext) ?: return false
    val pendingIntentUid = runCatching { sentIntent.creatorUid }.getOrNull() ?: return false
    val pendingIntentPackage = runCatching { sentIntent.creatorPackage }.getOrNull()
    return ShizukuSmsDiagnosticPolicy.isTrustedSendCaller(
      Process.myUid(),
      callerUid,
      installedAppUid,
      pendingIntentUid,
      pendingIntentPackage,
      DJAVEB_PACKAGE,
    )
  }

  private fun installedAppUid(serviceContext: Context): Int? {
    val identityToken = Binder.clearCallingIdentity()
    return try {
      runCatching { serviceContext.packageManager.getPackageUid(DJAVEB_PACKAGE, 0) }.getOrNull()
    } finally {
      Binder.restoreCallingIdentity(identityToken)
    }
  }

  private fun statusBundle(status: String) = Bundle().apply {
    putBoolean("isReady", false)
    putString("status", status)
    putString("telecomCallState", DebugCallState.UNKNOWN.name.lowercase())
    putString("telephonyCallState", DebugCallState.UNKNOWN.name.lowercase())
  }

  private companion object {
    const val DJAVEB_PACKAGE = "dev.djaveb.app"
    const val TEST_MESSAGE = "Djaveb SMS test. Please confirm you received this message."
  }
}
