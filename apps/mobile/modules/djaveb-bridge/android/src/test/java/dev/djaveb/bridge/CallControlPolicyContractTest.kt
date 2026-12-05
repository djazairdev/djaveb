package dev.djaveb.bridge

import android.telecom.Call
import android.telecom.TelecomManager

internal object CallControlPolicyContractTest {
  @JvmStatic
  fun main(args: Array<String>) {
    check(CallControlPolicy.isApprovedSimIndex(0))
    check(!CallControlPolicy.isApprovedSimIndex(1))
    check(!CallControlPolicy.isApprovedSimIndex(-1))

    val directIntentExtras = mapOf(CallAttemptDispatcher.EXTRA_ATTEMPT_ID to ATTEMPT_ID)
    check(CallAttemptExtras.extractAttemptId(directIntentExtras::get) == ATTEMPT_ID)
    val nestedOnlyIntentExtras = mapOf(TelecomManager.EXTRA_OUTGOING_CALL_EXTRAS to ATTEMPT_ID)
    check(CallAttemptExtras.extractAttemptId(nestedOnlyIntentExtras::get) == null)
    check(CallAttemptExtras.extractAttemptId { throw IllegalStateException() } == null)

    val matchingOutgoingCall = CallOwnershipFacts(
      callDirection = Call.Details.DIRECTION_OUTGOING,
      selectedAccountMatches = true,
      outgoingAttemptId = ATTEMPT_ID,
      activeAttemptId = ATTEMPT_ID,
      attemptState = CallAttemptLedger.DISPATCHING,
    )
    check(CallControlPolicy.isOwnedOutgoingCall(matchingOutgoingCall))
    check(!CallControlPolicy.isOwnedOutgoingCall(matchingOutgoingCall.copy(callDirection = Call.Details.DIRECTION_INCOMING)))
    check(!CallControlPolicy.isOwnedOutgoingCall(matchingOutgoingCall.copy(callDirection = Call.Details.DIRECTION_UNKNOWN)))
    check(!CallControlPolicy.isOwnedOutgoingCall(matchingOutgoingCall.copy(selectedAccountMatches = false)))
    check(!CallControlPolicy.isOwnedOutgoingCall(matchingOutgoingCall.copy(outgoingAttemptId = "different")))
    check(!CallControlPolicy.isOwnedOutgoingCall(matchingOutgoingCall.copy(outgoingAttemptId = null)))
    check(!CallControlPolicy.isOwnedOutgoingCall(matchingOutgoingCall.copy(activeAttemptId = null)))
    check(!CallControlPolicy.isOwnedOutgoingCall(matchingOutgoingCall.copy(attemptState = CallAttemptLedger.PREPARED)))
    check(CallControlPolicy.isOwnedOutgoingCall(matchingOutgoingCall.copy(attemptState = CallAttemptLedger.QUARANTINED)))

    check(!CallControlPolicy.canDispatchAfterWatchdogSetup(wakeLockAcquired = false, deadlineScheduled = false))
    check(!CallControlPolicy.canDispatchAfterWatchdogSetup(wakeLockAcquired = false, deadlineScheduled = true))
    check(!CallControlPolicy.canDispatchAfterWatchdogSetup(wakeLockAcquired = true, deadlineScheduled = false))
    check(CallControlPolicy.canDispatchAfterWatchdogSetup(wakeLockAcquired = true, deadlineScheduled = true))

    check(CallControlPolicy.isCurrentOwnedCall(true, ATTEMPT_ID, ATTEMPT_ID))
    check(!CallControlPolicy.isCurrentOwnedCall(false, ATTEMPT_ID, ATTEMPT_ID))
    check(!CallControlPolicy.isCurrentOwnedCall(true, ATTEMPT_ID, "another-attempt"))
    check(!CallControlPolicy.isCurrentOwnedCall(true, ATTEMPT_ID, null))
    check(CallControlPolicy.canReleaseCallCapacity(true, true, false, Call.STATE_DISCONNECTED))
    check(CallControlPolicy.shouldRecordRecoveryFailure(false, false, false))
    check(!CallControlPolicy.shouldRecordRecoveryFailure(false, false, true))
    check(CallControlPolicy.shouldRecordRecoveryFailure(false, true, true))
    check(!CallControlPolicy.canReleaseCallCapacity(false, true, false, Call.STATE_DISCONNECTED))
    check(!CallControlPolicy.canReleaseCallCapacity(true, false, false, Call.STATE_DISCONNECTED))
    check(!CallControlPolicy.canReleaseCallCapacity(true, true, true, Call.STATE_DISCONNECTED))

    val potentiallyLiveCallStates = listOf(
      Call.STATE_NEW,
      Call.STATE_DIALING,
      Call.STATE_RINGING,
      Call.STATE_HOLDING,
      Call.STATE_ACTIVE,
      Call.STATE_SELECT_PHONE_ACCOUNT,
      Call.STATE_CONNECTING,
      Call.STATE_DISCONNECTING,
      Call.STATE_PULLING_CALL,
      Call.STATE_AUDIO_PROCESSING,
      Call.STATE_SIMULATED_RINGING,
    )
    potentiallyLiveCallStates.forEach { state ->
      check(recovery(state, 120_000L) == CallRecoveryDecision.RETRY_DISCONNECT)
      check(!CallControlPolicy.canReleaseCallCapacity(true, true, false, state))
    }
    check(recovery(UNRECOGNIZED_CALL_STATE, 120_000L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(!CallControlPolicy.canReleaseCallCapacity(true, true, false, UNRECOGNIZED_CALL_STATE))

    val removedCallStillOwned = CallControlPolicy.canContinueRemovedCall(true, true, false)
    check(removedCallStillOwned)
    check(recovery(Call.STATE_HOLDING, 120_000L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(!CallControlPolicy.canReleaseCallCapacity(true, true, false, Call.STATE_HOLDING))
    check(recovery(Call.STATE_DISCONNECTING, 120_000L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(!CallControlPolicy.canReleaseCallCapacity(true, true, false, Call.STATE_DISCONNECTING))
    check(!CallControlPolicy.canContinueRemovedCall(false, true, false))
    check(!CallControlPolicy.canContinueRemovedCall(true, false, false))
    check(!CallControlPolicy.canContinueRemovedCall(true, true, true))

    check(recovery(Call.STATE_ACTIVE, 119_000L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(recovery(Call.STATE_ACTIVE, 119_999L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(recovery(Call.STATE_ACTIVE, 120_000L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(recovery(Call.STATE_ACTIVE, 120_001L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(recovery(Call.STATE_DIALING, 120_001L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(recovery(Call.STATE_RINGING, 120_001L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(recovery(Call.STATE_DISCONNECTING, 120_001L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(recovery(Call.STATE_DISCONNECTED, 119_999L) == CallRecoveryDecision.CONFIRM_END)
    check(recovery(Call.STATE_DISCONNECTED, 120_001L) == CallRecoveryDecision.CONFIRM_LATE_FAILURE)
    check(CallControlPolicy.disconnectRecoveryDecision(false, true, Call.STATE_ACTIVE, 10L, 0L, TOTAL_LIMIT_MS) == CallRecoveryDecision.QUARANTINE)
    check(CallControlPolicy.disconnectRecoveryDecision(true, false, Call.STATE_ACTIVE, 10L, 0L, TOTAL_LIMIT_MS) == CallRecoveryDecision.QUARANTINE)
    check(CallControlPolicy.disconnectRecoveryDecision(true, true, Call.STATE_ACTIVE, 1L, 2L, TOTAL_LIMIT_MS) == CallRecoveryDecision.QUARANTINE)

    check(CallControlPolicy.nextRecoveryPollDelay(500L, 750L, false, 250L) == 250L)
    check(CallControlPolicy.nextRecoveryPollDelay(500L, 750L, true, 250L) == 250L)
    check(CallControlPolicy.nextRecoveryPollDelay(750L, 750L, true, 250L) == 0L)
    check(CallControlPolicy.monitorInterval(119_999L) == 250L)
    check(CallControlPolicy.monitorInterval(120_000L) == 1_000L)
    check(CallControlPolicy.disconnectBackoff(1) == 250L)
    check(CallControlPolicy.disconnectBackoff(2) == 500L)
    check(CallControlPolicy.disconnectBackoff(3) == 1_000L)
    check(CallControlPolicy.disconnectBackoff(10) == 1_000L)
    check(CallControlPolicy.nextRecoveryPollDelay(10_000L, 10_250L, true, 1_000L) == 250L)
    check(CallControlPolicy.nextRecoveryPollDelay(10_250L, 10_250L, true, 1_000L) == 0L)

    val noCallBeforeRing = noCallIntent(29_999L)
    check(noCallBeforeRing.deadline == CallDeadline.NONE)
    check(!noCallBeforeRing.recoveryRequested)
    check(!noCallBeforeRing.terminalFailure)
    check(noCallBeforeRing.mustQuarantine)
    val noCallAtRingLimit = noCallIntent(30_000L)
    check(noCallAtRingLimit.deadline == CallDeadline.RING_LIMIT)
    check(noCallAtRingLimit.recoveryRequested)
    check(!noCallAtRingLimit.terminalFailure)
    check(noCallAtRingLimit.mustQuarantine)
    val noCallAtDisconnectLead = noCallIntent(119_000L)
    check(noCallAtDisconnectLead.deadline == CallDeadline.TOTAL_DISCONNECT_REQUEST)
    check(noCallAtDisconnectLead.recoveryRequested)
    check(!noCallAtDisconnectLead.terminalFailure)
    check(noCallAtDisconnectLead.mustQuarantine)
    val noCallAtTotalLimit = noCallIntent(120_000L)
    check(noCallAtTotalLimit.deadline == CallDeadline.TOTAL_LIMIT)
    check(noCallAtTotalLimit.recoveryRequested)
    check(noCallAtTotalLimit.terminalFailure)
    check(noCallAtTotalLimit.mustQuarantine)

    listOf(30_000L, 119_000L, 120_000L).forEach { arrivalElapsedMs ->
      val beforeArrival = noCallIntent(arrivalElapsedMs - 1L)
      val lateOwnedCallIntent = CallControlPolicy.latchDeadlineIntent(arrivalElapsedMs, 0L, null, beforeArrival.recoveryRequested, beforeArrival.terminalFailure, true)
      check(!lateOwnedCallIntent.mustQuarantine)
      check(lateOwnedCallIntent.recoveryRequested)
      check(CallControlPolicy.shouldIssueDisconnect(lateOwnedCallIntent.recoveryRequested, arrivalElapsedMs, 0L))
      check(recovery(Call.STATE_DIALING, arrivalElapsedMs) == CallRecoveryDecision.RETRY_DISCONNECT)
    }
    check(noCallAtTotalLimit.recoveryRequested)
    check(recovery(Call.STATE_RINGING, 120_001L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(CallControlPolicy.disconnectRecoveryDecision(false, false, Call.STATE_DIALING, 120_001L, 0L, TOTAL_LIMIT_MS) == CallRecoveryDecision.QUARANTINE)
    check(!CallControlPolicy.canControlOwnedCall(false, false, false))
    check(recovery(Call.STATE_DISCONNECTED, 120_001L) == CallRecoveryDecision.CONFIRM_LATE_FAILURE)
    check(CallControlPolicy.shouldRecordRecoveryFailure(true, noCallAtTotalLimit.terminalFailure, true))
    check(CallControlPolicy.canReleaseCallCapacity(true, true, false, Call.STATE_DISCONNECTED))
    check(!CallControlPolicy.canReleaseCallCapacity(false, false, false, Call.STATE_DISCONNECTED))

    val noCallRecoveryState = CallAttemptDeadlineIntent()
    val stateBeforeRingLimit = noCallRecoveryState.observe(29_999L, 0L, null, false)
    check(stateBeforeRingLimit.mustQuarantine && !stateBeforeRingLimit.recoveryRequested && !stateBeforeRingLimit.terminalFailure)
    val stateAtRingLimit = noCallRecoveryState.observe(30_000L, 0L, null, false)
    check(stateAtRingLimit.mustQuarantine && stateAtRingLimit.recoveryRequested && !stateAtRingLimit.terminalFailure)
    val stateAtDisconnectLead = noCallRecoveryState.observe(119_000L, 0L, null, false)
    check(stateAtDisconnectLead.deadline == CallDeadline.TOTAL_DISCONNECT_REQUEST && stateAtDisconnectLead.recoveryRequested && !stateAtDisconnectLead.terminalFailure)
    val stateAtAbsoluteLimit = noCallRecoveryState.observe(120_000L, 0L, null, false)
    check(stateAtAbsoluteLimit.mustQuarantine && stateAtAbsoluteLimit.recoveryRequested && stateAtAbsoluteLimit.terminalFailure)

    listOf(30_000L, 119_000L, 120_000L).forEach { arrivalElapsedMs ->
      val controllerDeadlineState = CallAttemptDeadlineIntent()
      val noCallObservation = controllerDeadlineState.observe(arrivalElapsedMs - 1L, 0L, null, false)
      val ownedCallObservation = controllerDeadlineState.observe(arrivalElapsedMs, 0L, null, true)
      check(!ownedCallObservation.mustQuarantine)
      check(ownedCallObservation.recoveryRequested)
      check(ownedCallObservation.terminalFailure == (arrivalElapsedMs >= 120_000L))
      check(CallControlPolicy.shouldIssueDisconnect(ownedCallObservation.recoveryRequested, arrivalElapsedMs, 0L))
      check(noCallObservation.mustQuarantine)
    }

    val mismatchedDeadlineState = CallAttemptDeadlineIntent()
    val mismatchedIntent = mismatchedDeadlineState.observe(120_000L, 0L, null, false)
    check(mismatchedIntent.mustQuarantine && mismatchedIntent.recoveryRequested && mismatchedIntent.terminalFailure)
    check(!CallControlPolicy.canControlOwnedCall(false, false, false))
    check(CallControlPolicy.disconnectRecoveryDecision(false, false, Call.STATE_DIALING, 120_001L, 0L, TOTAL_LIMIT_MS) == CallRecoveryDecision.QUARANTINE)
    check(mismatchedDeadlineState.recoveryRequested && mismatchedDeadlineState.terminalFailure)

    val lateEndedDeadlineState = CallAttemptDeadlineIntent()
    lateEndedDeadlineState.observe(120_000L, 0L, null, false)
    val lateDisconnectedIntent = lateEndedDeadlineState.observe(120_001L, 0L, null, true)
    check(lateDisconnectedIntent.recoveryRequested && lateDisconnectedIntent.terminalFailure)
    check(recovery(Call.STATE_DISCONNECTED, 120_001L) == CallRecoveryDecision.CONFIRM_LATE_FAILURE)
    check(CallControlPolicy.shouldRecordRecoveryFailure(true, lateDisconnectedIntent.terminalFailure, true))
    check(CallControlPolicy.canReleaseCallCapacity(true, true, false, Call.STATE_DISCONNECTED))

    check(CallControlPolicy.canRecoverExactCallAfterWakeLockFailure(true, true, false))
    check(recovery(Call.STATE_ACTIVE, 120_001L) == CallRecoveryDecision.RETRY_DISCONNECT)
    check(!CallControlPolicy.canRecoverExactCallAfterWakeLockFailure(false, true, false))
    check(!CallControlPolicy.canRecoverExactCallAfterWakeLockFailure(true, false, false))
    check(!CallControlPolicy.canRecoverExactCallAfterWakeLockFailure(true, true, true))

    check(deadline(29_999L, connectedAt = null) == CallDeadline.NONE)
    check(deadline(30_000L, connectedAt = null) == CallDeadline.RING_LIMIT)
    check(deadline(30_000L, connectedAt = 1L) == CallDeadline.NONE)
    check(deadline(118_999L, connectedAt = 1L) == CallDeadline.NONE)
    check(deadline(119_000L, connectedAt = 1L) == CallDeadline.TOTAL_DISCONNECT_REQUEST)
    check(deadline(119_999L, connectedAt = 1L) == CallDeadline.TOTAL_DISCONNECT_REQUEST)
    check(deadline(120_000L, connectedAt = 1L) == CallDeadline.TOTAL_LIMIT)
    check(deadline(120_000L, connectedAt = null) == CallDeadline.TOTAL_LIMIT)
    check(CallControlPolicy.deadlineElapsed(4L, 5L, null, RING_LIMIT_MS, TOTAL_LIMIT_MS, TOTAL_DISCONNECT_LEAD_MS) == CallDeadline.UNCERTAIN)
  }

  private fun deadline(now: Long, connectedAt: Long?) = CallControlPolicy.deadlineElapsed(
    now,
    0L,
    connectedAt,
    RING_LIMIT_MS,
    TOTAL_LIMIT_MS,
    TOTAL_DISCONNECT_LEAD_MS,
  )

  private fun recovery(callState: Int, now: Long) = CallControlPolicy.disconnectRecoveryDecision(
    isExactCall = true,
    attemptMatches = true,
    callState = callState,
    nowElapsedMs = now,
    dispatchStartedElapsedMs = 0L,
    totalLimitMs = TOTAL_LIMIT_MS,
  )

  private fun noCallIntent(now: Long) = CallControlPolicy.latchDeadlineIntent(now, 0L, null, false, false, false)

  private const val ATTEMPT_ID = "8d788109-9209-4a24-a3ec-9f902508ca29"
  private const val RING_LIMIT_MS = 30_000L
  private const val TOTAL_LIMIT_MS = 120_000L
  private const val TOTAL_DISCONNECT_LEAD_MS = 1_000L
  private const val UNRECOGNIZED_CALL_STATE = Int.MIN_VALUE
}
