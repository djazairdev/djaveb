package dev.djaveb.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.telecom.TelecomManager
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager

internal object DebugSmsComparisonProbe {
  private const val SHELL_UID = 2000
  private const val SHELL_PACKAGE = "com.android.shell"

  fun inspect(context: Context): Bundle = inspect(context, Process.myUid()).toComparisonBundle()

  fun inspectBundle(context: Context, uid: Int): Bundle = inspect(context, uid).toComparisonBundle()

  fun inspect(context: Context, uid: Int): DebugSmsProcessProbe {
    val packageManager = context.packageManager
    val packageName = if (uid == SHELL_UID) SHELL_PACKAGE else context.packageName
    val phoneStatePermission = readPermission(packageManager, Manifest.permission.READ_PHONE_STATE, packageName)
    val sendSmsPermission = readPermission(packageManager, Manifest.permission.SEND_SMS, packageName)
    val subscriptionFeature = readFeature(packageManager, PackageManager.FEATURE_TELEPHONY_SUBSCRIPTION)
    val messagingFeature = readFeature(packageManager, PackageManager.FEATURE_TELEPHONY_MESSAGING)
    val subscriptionManager = context.getSystemService(SubscriptionManager::class.java)
    val activeList = readActiveSubscriptions(subscriptionManager, phoneStatePermission)
    val records = activeList.records.map { readSubscriptionRecord(context, it) }
    val defaultSms = readDefaultSmsSubscriptionId()
    val telecom = readTelecom(context)
    val telephony = readTelephony(context)
    val slotZeroIds = readSlotZeroIds(subscriptionManager, phoneStatePermission)
    val verifiedSlotZero = verifySlotZeroIds(context, slotZeroIds.value)
    val activeCandidate = matchSlotZeroDjezzy(records)
    return DebugSmsProcessProbe(
      uid,
      phoneStatePermission,
      sendSmsPermission,
      subscriptionFeature,
      messagingFeature,
      activeList.outcome,
      activeList.exceptionClass,
      records,
      activeCandidate.second,
      activeCandidate.first,
      defaultSms.outcome,
      defaultSms.exceptionClass,
      defaultSms.value,
      telecom.outcome,
      telecom.exceptionClass,
      telecom.value ?: DebugCallState.UNKNOWN,
      telephony.outcome,
      telephony.exceptionClass,
      telephony.value ?: DebugCallState.UNKNOWN,
      slotZeroIds.outcome,
      slotZeroIds.exceptionClass,
      slotZeroIds.value?.size,
      verifiedSlotZero.first,
      verifiedSlotZero.second,
    )
  }

  private data class ProbeRead<T>(
    val outcome: DebugProbeOutcome,
    val exceptionClass: DebugProbeExceptionClass,
    val value: T?,
  )

  private data class ActiveListRead(
    val outcome: DebugProbeOutcome,
    val exceptionClass: DebugProbeExceptionClass,
    val records: List<SubscriptionInfo>,
  )

  private fun readPermission(
    packageManager: PackageManager,
    permission: String,
    packageName: String,
  ): DebugProbePermission = runCatching {
    if (packageManager.checkPermission(permission, packageName) == PackageManager.PERMISSION_GRANTED) {
      DebugProbePermission.GRANTED
    } else {
      DebugProbePermission.DENIED
    }
  }.getOrDefault(DebugProbePermission.ERROR)

  private fun readFeature(packageManager: PackageManager, feature: String): DebugProbeFeature = runCatching {
    if (packageManager.hasSystemFeature(feature)) DebugProbeFeature.PRESENT else DebugProbeFeature.ABSENT
  }.getOrDefault(DebugProbeFeature.ERROR)

  private fun readActiveSubscriptions(
    manager: SubscriptionManager?,
    permission: DebugProbePermission,
  ): ActiveListRead {
    if (permission == DebugProbePermission.DENIED) {
      return ActiveListRead(DebugProbeOutcome.PERMISSION_DENIED, DebugProbeExceptionClass.NONE, emptyList())
    }
    if (permission == DebugProbePermission.ERROR || manager == null) {
      return ActiveListRead(DebugProbeOutcome.UNAVAILABLE, DebugProbeExceptionClass.NONE, emptyList())
    }
    return runCatching { manager.activeSubscriptionInfoList }.fold(
      onSuccess = { records ->
        when {
          records == null -> ActiveListRead(DebugProbeOutcome.NULL_RESULT, DebugProbeExceptionClass.NONE, emptyList())
          records.isEmpty() -> ActiveListRead(DebugProbeOutcome.EMPTY, DebugProbeExceptionClass.NONE, emptyList())
          else -> ActiveListRead(DebugProbeOutcome.AVAILABLE, DebugProbeExceptionClass.NONE, records)
        }
      },
      onFailure = { error ->
        ActiveListRead(DebugProbeOutcome.ERROR, exceptionClass(error), emptyList())
      },
    )
  }

  private fun readSubscriptionRecord(context: Context, info: SubscriptionInfo): DebugProbeRecord {
    val subscriptionId = runCatching { info.subscriptionId }.getOrNull()
    val slotIndex = runCatching { info.simSlotIndex }.getOrNull()
    val portIndex = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      runCatching { info.portIndex }.getOrNull()?.takeIf { it >= 0 }
    } else {
      null
    }
    val portState = when {
      Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU -> DebugPortState.UNSUPPORTED
      portIndex != null -> DebugPortState.AVAILABLE
      else -> DebugPortState.UNKNOWN
    }
    val operator = runCatching {
      subscriptionId?.let { id ->
        context.getSystemService(TelephonyManager::class.java)
          ?.createForSubscriptionId(id)
          ?.simOperatorName
      }
    }.getOrNull()
    val carrierMatch = when {
      operator.isNullOrBlank() -> DebugProbeMatch.UNKNOWN
      operator.contains("djezzy", ignoreCase = true) -> DebugProbeMatch.MATCH
      else -> DebugProbeMatch.NO_MATCH
    }
    return DebugProbeRecord(subscriptionId, slotIndex, portIndex, portState, carrierMatch)
  }

  private fun readDefaultSmsSubscriptionId(): ProbeRead<Int> = runCatching {
    SubscriptionManager.getDefaultSmsSubscriptionId()
  }.fold(
    onSuccess = { id ->
      if (id == SubscriptionManager.INVALID_SUBSCRIPTION_ID) {
        ProbeRead(DebugProbeOutcome.EMPTY, DebugProbeExceptionClass.NONE, null)
      } else {
        ProbeRead(DebugProbeOutcome.AVAILABLE, DebugProbeExceptionClass.NONE, id)
      }
    },
    onFailure = { error -> ProbeRead(DebugProbeOutcome.ERROR, exceptionClass(error), null) },
  )

  private fun readTelecom(context: Context): ProbeRead<DebugCallState> {
    val manager = context.getSystemService(TelecomManager::class.java)
      ?: return ProbeRead(DebugProbeOutcome.UNAVAILABLE, DebugProbeExceptionClass.NONE, null)
    return runCatching { manager.isInCall }.fold(
      onSuccess = { active ->
        ProbeRead(
          DebugProbeOutcome.AVAILABLE,
          DebugProbeExceptionClass.NONE,
          if (active) DebugCallState.ACTIVE else DebugCallState.IDLE,
        )
      },
      onFailure = { error -> ProbeRead(DebugProbeOutcome.ERROR, exceptionClass(error), null) },
    )
  }

  private fun readTelephony(context: Context): ProbeRead<DebugCallState> {
    val manager = context.getSystemService(TelephonyManager::class.java)
      ?: return ProbeRead(DebugProbeOutcome.UNAVAILABLE, DebugProbeExceptionClass.NONE, null)
    return runCatching { manager.callState }.fold(
      onSuccess = { state ->
        val callState = when (state) {
          TelephonyManager.CALL_STATE_IDLE -> DebugCallState.IDLE
          TelephonyManager.CALL_STATE_RINGING,
          TelephonyManager.CALL_STATE_OFFHOOK -> DebugCallState.ACTIVE
          else -> DebugCallState.UNKNOWN
        }
        val outcome = if (callState == DebugCallState.UNKNOWN) DebugProbeOutcome.NULL_RESULT else DebugProbeOutcome.AVAILABLE
        ProbeRead(outcome, DebugProbeExceptionClass.NONE, callState)
      },
      onFailure = { error -> ProbeRead(DebugProbeOutcome.ERROR, exceptionClass(error), null) },
    )
  }

  private fun readSlotZeroIds(
    manager: SubscriptionManager?,
    permission: DebugProbePermission,
  ): ProbeRead<IntArray> {
    if (permission == DebugProbePermission.DENIED) {
      return ProbeRead(DebugProbeOutcome.PERMISSION_DENIED, DebugProbeExceptionClass.NONE, null)
    }
    if (permission == DebugProbePermission.ERROR || manager == null) {
      return ProbeRead(DebugProbeOutcome.UNAVAILABLE, DebugProbeExceptionClass.NONE, null)
    }
    return runCatching { manager.getSubscriptionIds(0) }.fold(
      onSuccess = { ids ->
        when {
          ids == null -> ProbeRead(DebugProbeOutcome.NULL_RESULT, DebugProbeExceptionClass.NONE, null)
          ids.isEmpty() -> ProbeRead(DebugProbeOutcome.EMPTY, DebugProbeExceptionClass.NONE, ids)
          else -> ProbeRead(DebugProbeOutcome.AVAILABLE, DebugProbeExceptionClass.NONE, ids)
        }
      },
      onFailure = { error -> ProbeRead(DebugProbeOutcome.ERROR, exceptionClass(error), null) },
    )
  }

  private fun verifySlotZeroIds(context: Context, ids: IntArray?): Pair<Int?, DebugProbeMatch> {
    if (ids == null) return null to DebugProbeMatch.UNKNOWN
    if (ids.isEmpty()) return null to DebugProbeMatch.NO_MATCH
    if (ids.size != 1) return null to DebugProbeMatch.MULTIPLE
    val id = ids.single()
    if (id < 0) return null to DebugProbeMatch.NO_MATCH
    val slotIndex = runCatching { SubscriptionManager.getSlotIndex(id) }.getOrNull()
      ?: return null to DebugProbeMatch.UNKNOWN
    val operator = runCatching {
      context.getSystemService(TelephonyManager::class.java)
        ?.createForSubscriptionId(id)
        ?.simOperatorName
    }.getOrNull()
    return when {
      slotIndex != 0 -> null to DebugProbeMatch.NO_MATCH
      operator.isNullOrBlank() -> null to DebugProbeMatch.UNKNOWN
      !operator.contains("djezzy", ignoreCase = true) -> null to DebugProbeMatch.NO_MATCH
      else -> id to DebugProbeMatch.MATCH
    }
  }

  internal fun matchSlotZeroDjezzy(records: List<DebugProbeRecord>): Pair<Int?, DebugProbeMatch> {
    if (records.any {
        it.slotIndex == null || it.subscriptionId == null || it.carrierMatch == DebugProbeMatch.UNKNOWN ||
          it.portState == DebugPortState.UNKNOWN
      }
    ) {
      return null to DebugProbeMatch.UNKNOWN
    }
    val slotZeroRecords = records.filter { it.slotIndex == 0 }
    if (slotZeroRecords.size != 1) {
      return null to if (slotZeroRecords.isEmpty()) DebugProbeMatch.NO_MATCH else DebugProbeMatch.MULTIPLE
    }
    val match = slotZeroRecords.single()
    if (match.carrierMatch != DebugProbeMatch.MATCH) return null to match.carrierMatch
    return when {
      !ShizukuSmsDiagnosticPolicy.isValidExplicitSubscriptionId(match.subscriptionId) ->
        null to DebugProbeMatch.UNKNOWN
      else -> match.subscriptionId to DebugProbeMatch.MATCH
    }
  }

  internal fun appReadiness(probe: DebugSmsProcessProbe): DebugAppReadiness =
    ShizukuSmsDiagnosticPolicy.appReadiness(
      DebugSmsAppEvidence(
        probe.phoneStatePermission == DebugProbePermission.GRANTED,
        probe.activeListOutcome,
        probe.activeSlotZeroDjezzy,
        probe.activeSlotZeroDjezzySubscriptionId,
        probe.slotZeroIdsOutcome,
        probe.slotZeroVerification,
        probe.verifiedSlotZeroDjezzySubscriptionId,
        probe.telecomCallState,
        probe.telephonyCallState,
      ),
    )

  private fun exceptionClass(error: Throwable): DebugProbeExceptionClass = when (error) {
    is SecurityException -> DebugProbeExceptionClass.SECURITY
    is UnsupportedOperationException -> DebugProbeExceptionClass.UNSUPPORTED
    is IllegalArgumentException -> DebugProbeExceptionClass.INVALID_ARGUMENT
    is IllegalStateException -> DebugProbeExceptionClass.ILLEGAL_STATE
    else -> DebugProbeExceptionClass.OTHER
  }

}
