package dev.djaveb.bridge

import android.telephony.TelephonyManager

internal enum class DebugCallState {
  IDLE,
  ACTIVE,
  UNKNOWN,
}

internal enum class DebugFeatureState {
  PRESENT,
  ABSENT,
  ERROR,
}

internal enum class DebugDefaultSmsLookupState {
  VALID,
  INVALID,
  PERMISSION_DENIED,
  ERROR,
}

internal enum class DebugSubscriptionListState {
  AVAILABLE,
  UNAVAILABLE,
  PERMISSION_DENIED,
  ERROR,
}

internal enum class DebugCarrierMatch {
  MATCH,
  NO_MATCH,
  UNKNOWN,
}

internal enum class DebugPortState {
  AVAILABLE,
  UNSUPPORTED,
  UNKNOWN,
}

internal data class DebugSubscriptionRecord(
  val subscriptionId: Int?,
  val slotIndex: Int?,
  val portIndex: Int?,
  val portState: DebugPortState,
  val carrierMatch: DebugCarrierMatch,
)

internal enum class DebugSelectionState {
  READY,
  NO_MATCH,
  MULTIPLE_MATCHES,
  INVALID_SUBSCRIPTION_ID,
  LOOKUP_UNAVAILABLE,
  LOOKUP_ERROR,
  RECORD_UNVERIFIED,
}

internal data class DebugSubscriptionSelection(
  val state: DebugSelectionState,
  val subscriptionId: Int?,
)

internal data class DebugSmsDiagnostic(
  val featureState: DebugFeatureState,
  val defaultSmsLookupState: DebugDefaultSmsLookupState,
  val subscriptionListState: DebugSubscriptionListState,
  val records: List<DebugSubscriptionRecord>,
  val selection: DebugSubscriptionSelection,
)

internal data class DebugSmsPreflight(
  val isReady: Boolean,
  val status: String,
  val diagnostic: DebugSmsDiagnostic,
  val telecomCallState: DebugCallState,
  val telephonyCallState: DebugCallState,
) {
  val subscriptionId: Int? get() = diagnostic.selection.subscriptionId
}

internal data class DebugSmsReadinessFacts(
  val uid: Int,
  val hasSmsPermission: Boolean?,
  val hasPhoneStatePermission: Boolean?,
  val telecomCallState: DebugCallState,
  val telephonyCallState: DebugCallState,
  val diagnostic: DebugSmsDiagnostic,
)

internal object ShizukuSmsDiagnosticPolicy {
  const val SHELL_UID = 2000
  const val DJEZZY_SLOT_INDEX = 0
  private const val EXPECTED_CARRIER_NAME = "djezzy"

  fun normalizeRecipient(value: String): String? {
    val digits = value.filterNot(Char::isWhitespace)
    val national = Regex("^0[5-7][0-9]{8}$")
    val international = Regex("^\\+213[5-7][0-9]{8}$")
    return when {
      national.matches(digits) -> "+213${digits.drop(1)}"
      international.matches(digits) -> digits
      else -> null
    }
  }

  fun readTelecomCallState(readState: () -> Boolean?): DebugCallState =
    runCatching(readState).fold(
      onSuccess = { isInCall ->
        when (isInCall) {
          true -> DebugCallState.ACTIVE
          false -> DebugCallState.IDLE
          null -> DebugCallState.UNKNOWN
        }
      },
      onFailure = { DebugCallState.UNKNOWN },
    )

  fun readTelephonyCallState(readState: () -> Int?): DebugCallState =
    runCatching(readState).getOrNull()?.let { callState ->
      when (callState) {
        TelephonyManager.CALL_STATE_IDLE -> DebugCallState.IDLE
        TelephonyManager.CALL_STATE_RINGING,
        TelephonyManager.CALL_STATE_OFFHOOK -> DebugCallState.ACTIVE
        else -> DebugCallState.UNKNOWN
      }
    } ?: DebugCallState.UNKNOWN

  fun selectSubscription(
    listState: DebugSubscriptionListState,
    records: List<DebugSubscriptionRecord>,
  ): DebugSubscriptionSelection {
    if (listState == DebugSubscriptionListState.ERROR) {
      return DebugSubscriptionSelection(DebugSelectionState.LOOKUP_ERROR, null)
    }
    if (listState != DebugSubscriptionListState.AVAILABLE) {
      return DebugSubscriptionSelection(DebugSelectionState.LOOKUP_UNAVAILABLE, null)
    }
    if (records.any {
        it.slotIndex == null || it.slotIndex < 0 || it.subscriptionId == null ||
          it.carrierMatch == DebugCarrierMatch.UNKNOWN || it.portState == DebugPortState.UNKNOWN
      }
    ) {
      return DebugSubscriptionSelection(DebugSelectionState.RECORD_UNVERIFIED, null)
    }
    val matches = records.filter {
      it.slotIndex == DJEZZY_SLOT_INDEX && it.carrierMatch == DebugCarrierMatch.MATCH
    }
    if (matches.isEmpty()) return DebugSubscriptionSelection(DebugSelectionState.NO_MATCH, null)
    if (matches.size != 1) return DebugSubscriptionSelection(DebugSelectionState.MULTIPLE_MATCHES, null)
    val subscriptionId = matches.single().subscriptionId
    if (subscriptionId == null || subscriptionId < 0) {
      return DebugSubscriptionSelection(DebugSelectionState.INVALID_SUBSCRIPTION_ID, null)
    }
    return DebugSubscriptionSelection(DebugSelectionState.READY, subscriptionId)
  }

  fun preflight(facts: DebugSmsReadinessFacts): DebugSmsPreflight {
    val status = when {
      facts.uid != SHELL_UID -> "identity_rejected"
      facts.hasSmsPermission != true -> "sms_permission_denied"
      facts.hasPhoneStatePermission != true -> "phone_state_permission_denied"
      facts.telecomCallState == DebugCallState.ACTIVE || facts.telephonyCallState == DebugCallState.ACTIVE -> "device_busy"
      facts.telephonyCallState != DebugCallState.IDLE -> "call_state_unknown"
      facts.diagnostic.selection.state != DebugSelectionState.READY -> facts.diagnostic.selection.state.toStatus()
      else -> "ready"
    }
    return DebugSmsPreflight(
      status == "ready",
      status,
      facts.diagnostic,
      facts.telecomCallState,
      facts.telephonyCallState,
    )
  }

  fun sentResult(resultCode: Int, successCode: Int): String =
    if (resultCode == successCode) "sent" else "failed"

  fun submissionStatus(result: String): String = when (result) {
    "submitted" -> "submitted"
    "send_rejected", "duplicate_attempt", "submit_security_exception", "submit_unsupported_operation" -> "failed"
    else -> "ambiguous"
  }

  fun sendExceptionStatus(exception: RuntimeException): String =
    "submit_${DebugSmsTransportDiagnostic.exceptionCategory(exception)}"

  fun shouldAllowSend(isReady: Boolean, recipient: String?, hasAttempted: Boolean): Boolean =
    isReady && recipient != null && !hasAttempted

  fun isValidExplicitSubscriptionId(subscriptionId: Int?): Boolean =
    subscriptionId != null && subscriptionId >= 0 && subscriptionId != Int.MAX_VALUE

  fun matchesExplicitSmsSubscription(verifiedId: Int, managerId: Int): Boolean =
    isValidExplicitSubscriptionId(verifiedId) && verifiedId == managerId

  fun isCallStateSafe(telecomCallState: DebugCallState, telephonyCallState: DebugCallState): Boolean =
    telephonyCallState == DebugCallState.IDLE && telecomCallState != DebugCallState.ACTIVE

  fun isTrustedSendCaller(
    serviceUid: Int,
    callerUid: Int,
    installedAppUid: Int,
    pendingIntentUid: Int,
    pendingIntentPackage: String?,
    installedAppPackage: String,
  ): Boolean =
    isTrustedAppCaller(serviceUid, callerUid, installedAppUid) &&
      pendingIntentUid == installedAppUid && pendingIntentPackage == installedAppPackage

  fun isTrustedAppCaller(serviceUid: Int, callerUid: Int, installedAppUid: Int): Boolean =
    serviceUid == SHELL_UID && callerUid == installedAppUid

  fun appReadiness(evidence: DebugSmsAppEvidence): DebugAppReadiness = when {
    !evidence.hasPhoneStatePermission -> DebugAppReadiness.PHONE_PERMISSION_DENIED
    evidence.activeListOutcome != DebugProbeOutcome.AVAILABLE -> DebugAppReadiness.ACTIVE_LIST_UNAVAILABLE
    evidence.activeSlotZeroDjezzy != DebugProbeMatch.MATCH ||
      !isValidExplicitSubscriptionId(evidence.activeSubscriptionId) -> DebugAppReadiness.ACTIVE_SIM_UNVERIFIED
    evidence.directSlotOutcome != DebugProbeOutcome.AVAILABLE ||
      evidence.directSlotVerification != DebugProbeMatch.MATCH ||
      !isValidExplicitSubscriptionId(evidence.directSlotSubscriptionId) -> DebugAppReadiness.DIRECT_SLOT_UNVERIFIED
    evidence.activeSubscriptionId != evidence.directSlotSubscriptionId -> DebugAppReadiness.SUBSCRIPTION_ID_MISMATCH
    evidence.telecomCallState != DebugCallState.IDLE || evidence.telephonyCallState != DebugCallState.IDLE ->
      DebugAppReadiness.CALL_STATE_NOT_IDLE
    else -> DebugAppReadiness.READY
  }

  private fun DebugSelectionState.toStatus(): String = when (this) {
    DebugSelectionState.READY -> "ready"
    DebugSelectionState.NO_MATCH -> "djezzy_slot_1_not_found"
    DebugSelectionState.MULTIPLE_MATCHES -> "multiple_djezzy_slot_1_records"
    DebugSelectionState.INVALID_SUBSCRIPTION_ID -> "invalid_subscription_id"
    DebugSelectionState.LOOKUP_UNAVAILABLE -> "subscription_list_unavailable"
    DebugSelectionState.LOOKUP_ERROR -> "subscription_list_error"
    DebugSelectionState.RECORD_UNVERIFIED -> "subscription_record_unverified"
  }
}
