package dev.djaveb.bridge

import android.telecom.Call

internal class CallAttemptDeadlineIntent {
  var recoveryRequested = false
    private set
  var terminalFailure = false
    private set
  var disconnectReason: String? = null
    private set

  fun requestRecovery() {
    recoveryRequested = true
    disconnectReason = CallAttemptLedger.REASON_USER_STOP
  }

  fun markTerminalFailure() {
    recoveryRequested = true
    terminalFailure = true
    disconnectReason = CallAttemptLedger.REASON_TOTAL_DEADLINE
  }

  fun observe(nowElapsedMs: Long, dispatchStartedElapsedMs: Long, connectedElapsedMs: Long?, exactCallPresent: Boolean): CallDeadlineIntent {
    val intent = CallControlPolicy.latchDeadlineIntent(nowElapsedMs, dispatchStartedElapsedMs, connectedElapsedMs, recoveryRequested, terminalFailure, exactCallPresent)
    recoveryRequested = intent.recoveryRequested
    terminalFailure = intent.terminalFailure
    disconnectReason = when (intent.deadline) {
      CallDeadline.RING_LIMIT -> CallAttemptLedger.REASON_RING_DEADLINE
      CallDeadline.TOTAL_DISCONNECT_REQUEST, CallDeadline.TOTAL_LIMIT -> CallAttemptLedger.REASON_TOTAL_DEADLINE
      else -> disconnectReason
    }
    return intent
  }

  fun reset() {
    recoveryRequested = false
    terminalFailure = false
    disconnectReason = null
  }
}

internal object CallAttemptDisconnectRequest {
  fun issue(ledger: CallAttemptLedger?, attemptId: String, call: ManagedCall, elapsedRealtimeMs: Long, reason: String): Boolean {
    if (ledger?.recordDisconnectRequested(attemptId, elapsedRealtimeMs, reason) != true) return false
    return try {
      call.call.disconnect()
      true
    } catch (_: RuntimeException) {
      false
    }
  }
}
