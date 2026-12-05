package dev.djaveb.bridge

import android.telecom.Call

internal data class CallOwnershipFacts(
  val callDirection: Int,
  val selectedAccountMatches: Boolean,
  val outgoingAttemptId: String?,
  val activeAttemptId: String?,
  val attemptState: String?,
)

internal data class CallDeadlineIntent(
  val deadline: CallDeadline,
  val recoveryRequested: Boolean,
  val terminalFailure: Boolean,
  val mustQuarantine: Boolean,
)

internal object CallControlPolicy {
  const val RING_LIMIT_MS = 30_000L
  const val TOTAL_LIMIT_MS = 120_000L
  const val TOTAL_DISCONNECT_LEAD_MS = 1_000L
  const val WATCHDOG_POLL_MS = 250L
  const val POST_DEADLINE_POLL_MS = 1_000L

  fun isApprovedSimIndex(simSlotIndex: Int): Boolean = simSlotIndex == APPROVED_SIM_INDEX

  fun isOwnedOutgoingCall(facts: CallOwnershipFacts): Boolean =
    facts.callDirection == Call.Details.DIRECTION_OUTGOING &&
      facts.selectedAccountMatches &&
      !facts.activeAttemptId.isNullOrBlank() &&
      facts.outgoingAttemptId == facts.activeAttemptId &&
      facts.attemptState in setOf(CallAttemptLedger.DISPATCHING, CallAttemptLedger.QUARANTINED)

  fun canDispatchAfterWatchdogSetup(wakeLockAcquired: Boolean, deadlineScheduled: Boolean): Boolean =
    wakeLockAcquired && deadlineScheduled

  fun isCurrentOwnedCall(isCurrentCall: Boolean, currentAttemptId: String?, callAttemptId: String?): Boolean =
    isCurrentCall && !currentAttemptId.isNullOrBlank() && currentAttemptId == callAttemptId

  fun canControlOwnedCall(isExactCall: Boolean, attemptMatches: Boolean, ownershipUncertain: Boolean): Boolean =
    isExactCall && attemptMatches && !ownershipUncertain

  fun canContinueRemovedCall(isExactCall: Boolean, attemptMatches: Boolean, ownershipUncertain: Boolean): Boolean =
    canControlOwnedCall(isExactCall, attemptMatches, ownershipUncertain)

  fun canRecoverExactCallAfterWakeLockFailure(isExactCall: Boolean, attemptMatches: Boolean, ownershipUncertain: Boolean): Boolean =
    canControlOwnedCall(isExactCall, attemptMatches, ownershipUncertain)

  fun canReleaseCallCapacity(isExactCall: Boolean, attemptMatches: Boolean, ownershipUncertain: Boolean, callState: Int): Boolean =
    isExactCall && attemptMatches && !ownershipUncertain && callState == Call.STATE_DISCONNECTED

  fun shouldRecordRecoveryFailure(isLate: Boolean, terminalFailure: Boolean, wakeLockHeld: Boolean): Boolean =
    isLate || terminalFailure || !wakeLockHeld

  fun shouldIssueDisconnect(recoveryRequested: Boolean, nowElapsedMs: Long, nextRecoveryElapsedMs: Long): Boolean =
    recoveryRequested && nowElapsedMs >= nextRecoveryElapsedMs

  fun latchDeadlineIntent(
    nowElapsedMs: Long,
    dispatchStartedElapsedMs: Long,
    connectedElapsedMs: Long?,
    recoveryWasRequested: Boolean,
    terminalFailureWasSet: Boolean,
    exactCallPresent: Boolean,
  ): CallDeadlineIntent {
    val deadline = deadlineElapsed(nowElapsedMs, dispatchStartedElapsedMs, connectedElapsedMs, RING_LIMIT_MS, TOTAL_LIMIT_MS, TOTAL_DISCONNECT_LEAD_MS)
    val recoveryDue = deadline in setOf(CallDeadline.RING_LIMIT, CallDeadline.TOTAL_DISCONNECT_REQUEST, CallDeadline.TOTAL_LIMIT)
    return CallDeadlineIntent(deadline, recoveryWasRequested || recoveryDue, terminalFailureWasSet || deadline == CallDeadline.TOTAL_LIMIT, !exactCallPresent)
  }

  fun nextRecoveryPollDelay(nowElapsedMs: Long, nextRecoveryElapsedMs: Long, recoveryRequested: Boolean, pollIntervalMs: Long): Long = when {
    !recoveryRequested -> pollIntervalMs
    nowElapsedMs >= nextRecoveryElapsedMs -> 0L
    else -> minOf(pollIntervalMs, nextRecoveryElapsedMs - nowElapsedMs)
  }

  fun monitorInterval(elapsedMs: Long): Long = if (elapsedMs >= TOTAL_LIMIT_MS) POST_DEADLINE_POLL_MS else WATCHDOG_POLL_MS

  fun disconnectBackoff(retryCount: Int): Long = BACKOFF_MS[(retryCount - 1).coerceAtLeast(0).coerceAtMost(BACKOFF_MS.lastIndex)]

  fun deadlineElapsed(
    nowElapsedMs: Long,
    dispatchStartedElapsedMs: Long,
    connectedElapsedMs: Long?,
    ringingLimitMs: Long,
    totalLimitMs: Long,
    totalDisconnectLeadMs: Long,
  ): CallDeadline = when {
    nowElapsedMs < dispatchStartedElapsedMs -> CallDeadline.UNCERTAIN
    nowElapsedMs - dispatchStartedElapsedMs >= totalLimitMs -> CallDeadline.TOTAL_LIMIT
    nowElapsedMs - dispatchStartedElapsedMs >= totalLimitMs - totalDisconnectLeadMs -> CallDeadline.TOTAL_DISCONNECT_REQUEST
    connectedElapsedMs == null && nowElapsedMs - dispatchStartedElapsedMs >= ringingLimitMs -> CallDeadline.RING_LIMIT
    else -> CallDeadline.NONE
  }

  fun disconnectRecoveryDecision(
    isExactCall: Boolean,
    attemptMatches: Boolean,
    callState: Int,
    nowElapsedMs: Long,
    dispatchStartedElapsedMs: Long,
    totalLimitMs: Long,
  ): CallRecoveryDecision {
    if (!isExactCall || !attemptMatches || nowElapsedMs < dispatchStartedElapsedMs) return CallRecoveryDecision.QUARANTINE
    val elapsed = nowElapsedMs - dispatchStartedElapsedMs
    if (callState == Call.STATE_DISCONNECTED) {
      return if (elapsed <= totalLimitMs) CallRecoveryDecision.CONFIRM_END else CallRecoveryDecision.CONFIRM_LATE_FAILURE
    }
    return CallRecoveryDecision.RETRY_DISCONNECT
  }

  private const val APPROVED_SIM_INDEX = 0
  private val BACKOFF_MS = longArrayOf(250L, 500L, 1_000L)
}

internal enum class CallDeadline {
  NONE,
  RING_LIMIT,
  TOTAL_DISCONNECT_REQUEST,
  TOTAL_LIMIT,
  UNCERTAIN,
}

internal enum class CallRecoveryDecision {
  CONFIRM_END,
  CONFIRM_LATE_FAILURE,
  RETRY_DISCONNECT,
  QUARANTINE,
}
