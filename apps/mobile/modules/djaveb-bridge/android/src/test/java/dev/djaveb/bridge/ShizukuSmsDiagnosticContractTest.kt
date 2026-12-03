package dev.djaveb.bridge

import android.telephony.TelephonyManager

internal object ShizukuSmsDiagnosticContractTest {
  @JvmStatic
  fun main(args: Array<String>) {
    check(ShizukuSmsDiagnosticPolicy.normalizeRecipient("0551234567") == "+213551234567")
    check(ShizukuSmsDiagnosticPolicy.normalizeRecipient("+213555123456") == "+213555123456")
    check(ShizukuSmsDiagnosticPolicy.normalizeRecipient("123") == null)
    check(ShizukuSmsDiagnosticPolicy.normalizeRecipient("+33123456789") == null)
    check(ShizukuSmsDiagnosticPolicy.isValidExplicitSubscriptionId(7))
    check(!ShizukuSmsDiagnosticPolicy.isValidExplicitSubscriptionId(-1))
    check(!ShizukuSmsDiagnosticPolicy.isValidExplicitSubscriptionId(Int.MAX_VALUE))
    check(ShizukuSmsDiagnosticPolicy.matchesExplicitSmsSubscription(7, 7))
    check(!ShizukuSmsDiagnosticPolicy.matchesExplicitSmsSubscription(7, 8))
    check(!ShizukuSmsDiagnosticPolicy.matchesExplicitSmsSubscription(Int.MAX_VALUE, Int.MAX_VALUE))
    check(!ShizukuSmsDiagnosticPolicy.matchesExplicitSmsSubscription(-1, -1))
    check(DebugSmsSentResultReceiver.preferencesForAction(DebugSmsSentResultReceiver.ACTION_APP_SMS_SENT) ==
      DebugSmsSentResultReceiver.APP_PREFERENCES_NAME)
    check(DebugSmsSentResultReceiver.preferencesForAction(DebugSmsSentResultReceiver.ACTION_SMS_SENT) ==
      DebugSmsSentResultReceiver.PREFERENCES_NAME)
    check(DebugSmsSentResultReceiver.preferencesForAction("dev.djaveb.bridge.debug.ACTION_SMS_SENT") == null)
    check(ShizukuSmsDiagnosticPolicy.isCallStateSafe(DebugCallState.UNKNOWN, DebugCallState.IDLE))
    check(!ShizukuSmsDiagnosticPolicy.isCallStateSafe(DebugCallState.ACTIVE, DebugCallState.IDLE))
    check(!ShizukuSmsDiagnosticPolicy.isCallStateSafe(DebugCallState.UNKNOWN, DebugCallState.UNKNOWN))
    check(ShizukuSmsDiagnosticPolicy.isTrustedSendCaller(2000, 10001, 10001, 10001, "dev.djaveb.app", "dev.djaveb.app"))
    check(!ShizukuSmsDiagnosticPolicy.isTrustedSendCaller(2000, 10002, 10001, 10001, "dev.djaveb.app", "dev.djaveb.app"))
    check(!ShizukuSmsDiagnosticPolicy.isTrustedSendCaller(2000, 10001, 10001, 10002, "dev.djaveb.app", "dev.djaveb.app"))
    check(!ShizukuSmsDiagnosticPolicy.isTrustedSendCaller(2000, 10001, 10001, 10001, "other.package", "dev.djaveb.app"))
    check(!ShizukuSmsDiagnosticPolicy.isTrustedSendCaller(1000, 10001, 10001, 10001, "dev.djaveb.app", "dev.djaveb.app"))

    val appEvidence = DebugSmsAppEvidence(
      true,
      DebugProbeOutcome.AVAILABLE,
      DebugProbeMatch.MATCH,
      7,
      DebugProbeOutcome.AVAILABLE,
      DebugProbeMatch.MATCH,
      7,
      DebugCallState.IDLE,
      DebugCallState.IDLE,
    )
    check(ShizukuSmsDiagnosticPolicy.appReadiness(appEvidence) == DebugAppReadiness.READY)
    check(ShizukuSmsDiagnosticPolicy.appReadiness(appEvidence.copy(hasPhoneStatePermission = false)) == DebugAppReadiness.PHONE_PERMISSION_DENIED)
    check(ShizukuSmsDiagnosticPolicy.appReadiness(appEvidence.copy(activeListOutcome = DebugProbeOutcome.ERROR)) == DebugAppReadiness.ACTIVE_LIST_UNAVAILABLE)
    check(ShizukuSmsDiagnosticPolicy.appReadiness(appEvidence.copy(activeSlotZeroDjezzy = DebugProbeMatch.MULTIPLE)) == DebugAppReadiness.ACTIVE_SIM_UNVERIFIED)
    check(ShizukuSmsDiagnosticPolicy.appReadiness(appEvidence.copy(directSlotVerification = DebugProbeMatch.UNKNOWN)) == DebugAppReadiness.DIRECT_SLOT_UNVERIFIED)
    check(ShizukuSmsDiagnosticPolicy.appReadiness(appEvidence.copy(directSlotSubscriptionId = 8)) == DebugAppReadiness.SUBSCRIPTION_ID_MISMATCH)
    check(ShizukuSmsDiagnosticPolicy.appReadiness(appEvidence.copy(telecomCallState = DebugCallState.UNKNOWN)) == DebugAppReadiness.CALL_STATE_NOT_IDLE)
    check(ShizukuSmsDiagnosticPolicy.appReadiness(appEvidence.copy(telephonyCallState = DebugCallState.ACTIVE)) == DebugAppReadiness.CALL_STATE_NOT_IDLE)

    val appRecord = DebugProbeRecord(7, 0, 0, DebugPortState.AVAILABLE, DebugProbeMatch.MATCH)
    val otherSlotRecord = DebugProbeRecord(8, 1, 0, DebugPortState.AVAILABLE, DebugProbeMatch.NO_MATCH)
    check(DebugSmsComparisonProbe.matchSlotZeroDjezzy(listOf(appRecord)) == (7 to DebugProbeMatch.MATCH))
    check(DebugSmsComparisonProbe.matchSlotZeroDjezzy(listOf(appRecord, otherSlotRecord)) == (7 to DebugProbeMatch.MATCH))
    check(DebugSmsComparisonProbe.matchSlotZeroDjezzy(listOf(appRecord, appRecord)) == (null to DebugProbeMatch.MULTIPLE))
    check(DebugSmsComparisonProbe.matchSlotZeroDjezzy(listOf(appRecord, appRecord.copy(subscriptionId = 9, carrierMatch = DebugProbeMatch.NO_MATCH))) == (null to DebugProbeMatch.MULTIPLE))
    check(DebugSmsComparisonProbe.matchSlotZeroDjezzy(listOf(appRecord.copy(portState = DebugPortState.UNKNOWN))) == (null to DebugProbeMatch.UNKNOWN))

    val matchingRecord = DebugSubscriptionRecord(7, 0, 0, DebugPortState.AVAILABLE, DebugCarrierMatch.MATCH)
    val diagnostic = DebugSmsDiagnostic(
      DebugFeatureState.PRESENT,
      DebugDefaultSmsLookupState.VALID,
      DebugSubscriptionListState.AVAILABLE,
      listOf(matchingRecord),
      ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord)),
    )
    val readyFacts = DebugSmsReadinessFacts(
      ShizukuSmsDiagnosticPolicy.SHELL_UID,
      true,
      true,
      DebugCallState.IDLE,
      DebugCallState.IDLE,
      diagnostic,
    )
    val ready = ShizukuSmsDiagnosticPolicy.preflight(readyFacts)
    check(ready.isReady && ready.status == "ready" && ready.subscriptionId == 7)
    check(ready.diagnostic.records.single() == matchingRecord)
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(diagnostic = diagnostic.copy(featureState = DebugFeatureState.ABSENT))).isReady)
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(diagnostic = diagnostic.copy(featureState = DebugFeatureState.ERROR))).isReady)
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(diagnostic = diagnostic.copy(defaultSmsLookupState = DebugDefaultSmsLookupState.INVALID))).isReady)
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(diagnostic = diagnostic.copy(defaultSmsLookupState = DebugDefaultSmsLookupState.PERMISSION_DENIED))).isReady)
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(diagnostic = diagnostic.copy(defaultSmsLookupState = DebugDefaultSmsLookupState.ERROR))).isReady)

    val noRecords = ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, emptyList())
    check(noRecords.state == DebugSelectionState.NO_MATCH)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.UNAVAILABLE, emptyList()).state == DebugSelectionState.LOOKUP_UNAVAILABLE)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.PERMISSION_DENIED, emptyList()).state == DebugSelectionState.LOOKUP_UNAVAILABLE)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.ERROR, emptyList()).state == DebugSelectionState.LOOKUP_ERROR)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord, matchingRecord)).state == DebugSelectionState.MULTIPLE_MATCHES)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord.copy(subscriptionId = -1))).state == DebugSelectionState.INVALID_SUBSCRIPTION_ID)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord.copy(slotIndex = null))).state == DebugSelectionState.RECORD_UNVERIFIED)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord.copy(slotIndex = -1))).state == DebugSelectionState.RECORD_UNVERIFIED)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord.copy(carrierMatch = DebugCarrierMatch.UNKNOWN))).state == DebugSelectionState.RECORD_UNVERIFIED)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord.copy(portIndex = null, portState = DebugPortState.UNKNOWN))).state == DebugSelectionState.RECORD_UNVERIFIED)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord.copy(slotIndex = 1))).state == DebugSelectionState.NO_MATCH)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord.copy(carrierMatch = DebugCarrierMatch.NO_MATCH))).state == DebugSelectionState.NO_MATCH)
    check(ShizukuSmsDiagnosticPolicy.selectSubscription(DebugSubscriptionListState.AVAILABLE, listOf(matchingRecord.copy(portState = DebugPortState.UNSUPPORTED, portIndex = null))).state == DebugSelectionState.READY)

    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(uid = 1000)).status == "identity_rejected")
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(hasSmsPermission = false)).status == "sms_permission_denied")
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(hasPhoneStatePermission = false)).status == "phone_state_permission_denied")
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(telecomCallState = DebugCallState.UNKNOWN)).isReady)
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(telecomCallState = DebugCallState.ACTIVE)).status == "device_busy")
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(telephonyCallState = DebugCallState.ACTIVE)).status == "device_busy")
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(telecomCallState = DebugCallState.UNKNOWN, telephonyCallState = DebugCallState.UNKNOWN)).status == "call_state_unknown")
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(telecomCallState = DebugCallState.IDLE, telephonyCallState = DebugCallState.UNKNOWN)).status == "call_state_unknown")
    check(ShizukuSmsDiagnosticPolicy.preflight(readyFacts.copy(diagnostic = diagnostic.copy(selection = noRecords))).status == "djezzy_slot_1_not_found")

    check(ShizukuSmsDiagnosticPolicy.readTelecomCallState { false } == DebugCallState.IDLE)
    check(ShizukuSmsDiagnosticPolicy.readTelecomCallState { true } == DebugCallState.ACTIVE)
    check(ShizukuSmsDiagnosticPolicy.readTelecomCallState { null } == DebugCallState.UNKNOWN)
    check(ShizukuSmsDiagnosticPolicy.readTelecomCallState { throw IllegalStateException() } == DebugCallState.UNKNOWN)
    check(ShizukuSmsDiagnosticPolicy.readTelephonyCallState { TelephonyManager.CALL_STATE_IDLE } == DebugCallState.IDLE)
    check(ShizukuSmsDiagnosticPolicy.readTelephonyCallState { TelephonyManager.CALL_STATE_RINGING } == DebugCallState.ACTIVE)
    check(ShizukuSmsDiagnosticPolicy.readTelephonyCallState { TelephonyManager.CALL_STATE_OFFHOOK } == DebugCallState.ACTIVE)
    check(ShizukuSmsDiagnosticPolicy.readTelephonyCallState { 99 } == DebugCallState.UNKNOWN)
    check(ShizukuSmsDiagnosticPolicy.readTelephonyCallState { null } == DebugCallState.UNKNOWN)
    check(ShizukuSmsDiagnosticPolicy.readTelephonyCallState { throw IllegalStateException() } == DebugCallState.UNKNOWN)
    check(ShizukuSmsDiagnosticPolicy.sentResult(-1, -1) == "sent")
    check(ShizukuSmsDiagnosticPolicy.sentResult(1, -1) == "failed")
    check(ShizukuSmsDiagnosticPolicy.sendExceptionStatus(SecurityException("sensitive message")) == "submit_security_exception")
    check(ShizukuSmsDiagnosticPolicy.sendExceptionStatus(UnsupportedOperationException()) == "submit_unsupported_operation")
    check(ShizukuSmsDiagnosticPolicy.sendExceptionStatus(IllegalStateException()) == "submit_illegal_state")
    val lookupError = NullPointerException("sensitive message").apply {
      stackTrace = arrayOf(StackTraceElement("android.telephony.TelephonyManager", "getSmsService", "TelephonyManager.java", 1))
    }
    check(DebugSmsTransportDiagnostic.serviceRead { 1 } == "capacity_reported")
    check(DebugSmsTransportDiagnostic.serviceRead { 0 } == "zero_or_unavailable")
    check(!DebugSmsTransportDiagnostic.isServiceLookupBroken("zero_or_unavailable"))
    check(DebugSmsTransportDiagnostic.isServiceLookupBroken(DebugSmsTransportDiagnostic.serviceRead { throw lookupError }))
    check(ShizukuSmsDiagnosticPolicy.sendExceptionStatus(lookupError) == "submit_sms_service_lookup_null")
    check(ShizukuSmsDiagnosticPolicy.sendExceptionStatus(NullPointerException()) == "submit_null_pointer")
    check(DebugSmsTransportDiagnostic.submissionDetail("submit_sms_service_lookup_null") == "submit_sms_service_lookup_null")
    check(DebugSmsTransportDiagnostic.submissionDetail("submit_unexpected_payload") == null)
    check(DebugSmsTransportDiagnostic.knownServiceRead("unexpected payload") == "unknown")
    check(ShizukuSmsDiagnosticPolicy.submissionStatus("submitted") == "submitted")
    check(ShizukuSmsDiagnosticPolicy.submissionStatus("send_rejected") == "failed")
    check(ShizukuSmsDiagnosticPolicy.submissionStatus("duplicate_attempt") == "failed")
    check(ShizukuSmsDiagnosticPolicy.submissionStatus("ambiguous") == "ambiguous")
    check(ShizukuSmsDiagnosticPolicy.submissionStatus("unknown") == "ambiguous")
    check(ShizukuSmsDiagnosticPolicy.submissionStatus("submit_sms_service_lookup_null") == "ambiguous")
    check(ShizukuSmsDiagnosticPolicy.submissionStatus("submit_security_exception") == "failed")
    check(ShizukuSmsDiagnosticPolicy.submissionStatus(DebugSmsTransportDiagnostic.BINDER_FAILURE) == "ambiguous")
    check(ShizukuSmsDiagnosticPolicy.shouldAllowSend(true, "+213555123456", false))
    check(!ShizukuSmsDiagnosticPolicy.shouldAllowSend(false, "+213555123456", false))
    check(!ShizukuSmsDiagnosticPolicy.shouldAllowSend(true, null, false))
    check(!ShizukuSmsDiagnosticPolicy.shouldAllowSend(true, "+213555123456", true))
  }
}
