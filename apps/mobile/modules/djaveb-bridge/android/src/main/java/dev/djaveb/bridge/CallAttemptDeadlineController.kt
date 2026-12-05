package dev.djaveb.bridge

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.telecom.Call

internal object CallAttemptDeadlineController {
  private val handler = Handler(Looper.getMainLooper())
  private var ledger: CallAttemptLedger? = null
  private var activeCall: ManagedCall? = null
  private var activeAttemptId: String? = null
  private var ownershipUncertain = false
  private var deadlineIntent = CallAttemptDeadlineIntent()
  private var recoveryCount = 0
  private var nextRecoveryElapsedMs = 0L
  private var scheduledCheck: Runnable? = null

  @Synchronized
  fun attach(context: Context) {
    CallAttemptWakeLock.attach(context)
    val attempt = ensureLedger(context).quarantineInterruptedAttempt() ?: return
    if (attempt.state != CallAttemptLedger.QUARANTINED || attempt.finishedElapsedMs != null) return
    activeAttemptId = attempt.attemptId
    ensureRecoveryLock(attempt.attemptId, null)
    scheduleCheck(attempt.attemptId, null, attempt.dispatchStartedElapsedMs ?: return, 0L)
  }

  @Synchronized
  fun onDispatchStarted(context: Context, attempt: CallAttempt): Boolean {
    CallAttemptWakeLock.attach(context)
    ensureLedger(context)
    if (activeAttemptId != null && activeAttemptId != attempt.attemptId) return false
    if (ledger?.read()?.let { it.attemptId == attempt.attemptId && it.state == CallAttemptLedger.DISPATCHING } != true) {
      return failBeforeDispatch(attempt.attemptId)
    }
    activeAttemptId = attempt.attemptId
    activeCall = null
    ownershipUncertain = false
    deadlineIntent.reset()
    recoveryCount = 0
    nextRecoveryElapsedMs = 0L
    val started = attempt.dispatchStartedElapsedMs ?: return failBeforeDispatch(attempt.attemptId)
    if (!CallAttemptWakeLock.acquire() || !scheduleCheck(attempt.attemptId, null, started, 0L)) return failBeforeDispatch(attempt.attemptId)
    return true
  }

  @Synchronized
  fun onDispatchFailure(attemptId: String) {
    if (activeAttemptId != attemptId) return
    if (ledger?.read()?.attemptId != attemptId) return
    quarantine()
    scheduleCurrentCheck()
  }

  @Synchronized
  fun onOwnedCallAdded(managedCall: ManagedCall) {
    val attempt = ledger?.read() ?: return quarantine()
    val started = attempt.dispatchStartedElapsedMs ?: return quarantine()
    if (ownershipUncertain || attempt.attemptId != activeAttemptId || attempt.attemptId != managedCall.attemptId) return quarantine()
    if (attempt.state !in setOf(CallAttemptLedger.DISPATCHING, CallAttemptLedger.QUARANTINED, CallAttemptLedger.TERMINATING)) return quarantine()
    if (activeCall != null && activeCall !== managedCall) return quarantine()
    activeCall = managedCall
    ensureRecoveryLock(attempt.attemptId, managedCall)
    if (managedCall.call.state == Call.STATE_ACTIVE && attempt.state == CallAttemptLedger.DISPATCHING) ledger?.markConnected(attempt.attemptId)
    scheduleCheck(attempt.attemptId, managedCall, started, 0L)
  }

  @Synchronized
  fun onOwnedCallConnected(managedCall: ManagedCall) {
    val id = activeAttemptId ?: return quarantine()
    if (!owns(id, managedCall)) return quarantine()
    val attempt = ledger?.read() ?: return quarantine()
    if (attempt.attemptId != id) return quarantine()
    if (attempt.state == CallAttemptLedger.DISPATCHING) ledger?.markConnected(id)
    scheduleCheck(id, managedCall, attempt.dispatchStartedElapsedMs ?: return quarantine(), 0L)
  }

  @Synchronized
  fun onUserStop(managedCall: ManagedCall) {
    val id = managedCall.attemptId ?: return
    if (!owns(id, managedCall)) return quarantine()
    if (ledger?.recordStopIntent(id, SystemClock.elapsedRealtime()) != true) {
      quarantine(id)
    }
    deadlineIntent.requestRecovery()
    scheduleCurrentCheck(0L)
  }

  @Synchronized
  fun onOwnedCallEnded(managedCall: ManagedCall) {
    val id = activeAttemptId ?: return
    if (CallControlPolicy.canContinueRemovedCall(activeCall === managedCall, activeAttemptId == id && managedCall.attemptId == id, ownershipUncertain)) processCurrent(id, managedCall)
  }

  @Synchronized
  fun onAmbiguousOwnership() {
    val attempt = ledger?.read() ?: return quarantine()
    activeAttemptId = attempt.attemptId
    ownershipUncertain = true
    quarantine()
    ensureRecoveryLock(attempt.attemptId, activeCall)
    scheduleCheck(attempt.attemptId, activeCall, attempt.dispatchStartedElapsedMs ?: return, 0L)
  }

  @Synchronized
  fun isOwnershipAmbiguous(): Boolean = ownershipUncertain

  @Synchronized
  fun isAttemptQuarantined(): Boolean = deadlineIntent.terminalFailure || ledger?.read()?.state in setOf(CallAttemptLedger.QUARANTINED, CallAttemptLedger.FAILED_CONFIRMED)

  /** Single process-scoped helper shared by every watchdog callback; never closed while callbacks may fire. */
  private fun ensureLedger(context: Context): CallAttemptLedger {
    val existing = ledger
    if (existing != null) return existing
    return CallAttemptLedger(context.applicationContext).also { ledger = it }
  }

  private fun scheduleCurrentCheck(delay: Long = CallControlPolicy.WATCHDOG_POLL_MS) {
    val attempt = ledger?.read() ?: return quarantine()
    val id = activeAttemptId ?: return quarantine()
    scheduleCheck(id, activeCall, attempt.dispatchStartedElapsedMs ?: return quarantine(), delay)
  }

  private fun scheduleCheck(id: String, call: ManagedCall?, started: Long, delay: Long): Boolean {
    scheduledCheck?.let(handler::removeCallbacks)
    val task = object : Runnable {
      override fun run() = synchronized(this@CallAttemptDeadlineController) {
        if (activeAttemptId != id || activeCall !== call) return@synchronized
        scheduledCheck = null
        processCheck(id, call, started)
      }
    }
    scheduledCheck = task
    if (handler.postDelayed(task, delay)) return true
    quarantine()
    return false
  }

  private fun processCheck(id: String, call: ManagedCall?, started: Long) {
    val attempt = ledger?.read() ?: return quarantine()
    if (attempt.attemptId != id || attempt.dispatchStartedElapsedMs != started) {
      if (activeAttemptId == id && activeCall === call) scheduleCheck(id, call, started, CallControlPolicy.monitorInterval(SystemClock.elapsedRealtime() - started))
      return
    }
    if (attempt.finishedElapsedMs != null) {
      ensureRecoveryLock(id, call)
      terminalFailure()
    }
    val now = SystemClock.elapsedRealtime()
    if (now < started) return quarantine()
    val current = call ?: activeCall
    if (current == null) return monitorWithoutCall(id, started, now, attempt.connectedElapsedMs)
    if (activeCall !== current || !owns(id, current) || ownershipUncertain) {
      ensureRecoveryLock(id, current)
      val intent = deadlineIntent.observe(now, started, attempt.connectedElapsedMs, false)
      if (intent.mustQuarantine || intent.terminalFailure) quarantine(id)
      quarantine()
      scheduleCheck(id, current, started, CallControlPolicy.monitorInterval(now - started))
      return
    }
    processCurrent(id, current)
  }

  private fun monitorWithoutCall(id: String, started: Long, now: Long, connectedAt: Long?) {
    ensureRecoveryLock(id, null)
    val intent = deadlineIntent.observe(now, started, connectedAt, false)
    if (intent.mustQuarantine || intent.terminalFailure) quarantine(id)
    scheduleCheck(id, null, started, CallControlPolicy.monitorInterval(now - started))
  }

  private fun processCurrent(id: String, call: ManagedCall) {
    val attempt = ledger?.read() ?: return quarantine()
    val started = attempt.dispatchStartedElapsedMs ?: return quarantine()
    if (attempt.attemptId != id) {
      scheduleCheck(id, call, started, CallControlPolicy.monitorInterval(SystemClock.elapsedRealtime() - started))
      return
    }
    if (!owns(id, call)) {
      val intent = deadlineIntent.observe(SystemClock.elapsedRealtime(), started, attempt.connectedElapsedMs, false)
      if (intent.mustQuarantine || intent.terminalFailure) quarantine(id)
      quarantine()
      scheduleCheck(id, call, started, CallControlPolicy.monitorInterval(SystemClock.elapsedRealtime() - started))
      return
    }
    if (ownershipUncertain) {
      ensureRecoveryLock(id, call)
      val intent = deadlineIntent.observe(SystemClock.elapsedRealtime(), started, attempt.connectedElapsedMs, false)
      if (intent.mustQuarantine || intent.terminalFailure) quarantine(id)
      quarantine()
      scheduleCheck(id, call, started, CallControlPolicy.monitorInterval(SystemClock.elapsedRealtime() - started))
      return
    }
    val now = SystemClock.elapsedRealtime()
    ensureRecoveryLock(id, call)
    val state = call.call.state
    if (state == Call.STATE_ACTIVE && attempt.connectedElapsedMs == null && attempt.state == CallAttemptLedger.DISPATCHING) ledger?.markConnected(id)
    val latest = ledger?.read() ?: return quarantine()
    val connected = latest.connectedElapsedMs ?: if (state == Call.STATE_ACTIVE) now else null
    val intent = deadlineIntent.observe(now, started, connected, true)
    if (intent.terminalFailure) terminalFailure()
    val deadline = intent.deadline
    val decision = CallControlPolicy.disconnectRecoveryDecision(activeCall === call, latest.attemptId == id && call.attemptId == id, call.call.state, now, started, CallControlPolicy.TOTAL_LIMIT_MS)
    when (decision) {
      CallRecoveryDecision.CONFIRM_END -> finish(id, call, false)
      CallRecoveryDecision.CONFIRM_LATE_FAILURE -> finish(id, call, true)
      CallRecoveryDecision.QUARANTINE -> {
        quarantine()
        scheduleCheck(id, call, started, CallControlPolicy.monitorInterval(now - started))
      }
      CallRecoveryDecision.RETRY_DISCONNECT -> {
        if (CallControlPolicy.shouldIssueDisconnect(deadlineIntent.recoveryRequested, now, nextRecoveryElapsedMs)) requestDisconnect(id, call, started)
        else scheduleCheck(id, call, started, CallControlPolicy.nextRecoveryPollDelay(now, nextRecoveryElapsedMs, deadlineIntent.recoveryRequested, CallControlPolicy.WATCHDOG_POLL_MS))
      }
    }
  }

  private fun requestDisconnect(id: String, call: ManagedCall, started: Long) {
    if (!CallControlPolicy.canControlOwnedCall(owns(id, call), activeAttemptId == id && call.attemptId == id, ownershipUncertain)) return quarantine(id)
    ensureRecoveryLock(id, call)
    val attempt = ledger?.read() ?: return quarantine()
    val now = SystemClock.elapsedRealtime()
    when (CallControlPolicy.disconnectRecoveryDecision(activeCall === call, attempt.attemptId == id && call.attemptId == id, call.call.state, now, started, CallControlPolicy.TOTAL_LIMIT_MS)) {
      CallRecoveryDecision.CONFIRM_END -> finish(id, call, false)
      CallRecoveryDecision.CONFIRM_LATE_FAILURE -> finish(id, call, true)
      CallRecoveryDecision.QUARANTINE -> {
        quarantine()
        scheduleCheck(id, call, started, CallControlPolicy.monitorInterval(now - started))
      }
      CallRecoveryDecision.RETRY_DISCONNECT -> {
        recoveryCount += 1
        val delay = CallControlPolicy.disconnectBackoff(recoveryCount)
        nextRecoveryElapsedMs = now + delay
        val reason = deadlineIntent.disconnectReason ?: CallAttemptLedger.REASON_RECOVERY
        if (!CallAttemptDisconnectRequest.issue(ledger, id, call, now, reason)) {
          quarantine()
        }
        scheduleCheck(id, call, started, delay)
      }
    }
  }

  private fun finish(id: String, call: ManagedCall, late: Boolean) {
    val attempt = ledger?.read() ?: return quarantine()
    val lockHeld = ensureRecoveryLock(id, call)
    if (!lockHeld) terminalFailure()
    if (!CallControlPolicy.canReleaseCallCapacity(activeCall === call, activeAttemptId == id && attempt.attemptId == id && call.attemptId == id, ownershipUncertain, call.call.state)) {
      quarantine(id)
      deadlineIntent.requestRecovery()
      scheduleCheck(id, call, attempt.dispatchStartedElapsedMs ?: return, CallControlPolicy.WATCHDOG_POLL_MS)
      return quarantine()
    }
    val recorded = if (CallControlPolicy.shouldRecordRecoveryFailure(late, deadlineIntent.terminalFailure, lockHeld)) ledger?.markFailed(id) else ledger?.markEnded(id)
    if (recorded != true) {
      quarantine(id)
      scheduleCheck(id, call, attempt.dispatchStartedElapsedMs ?: return, CallControlPolicy.WATCHDOG_POLL_MS)
      return
    }
    handler.post { CallControlState.removeOwnedCallAfterConfirmedEnd(call.call) }
    releaseCapacity()
  }

  private fun owns(id: String, call: ManagedCall): Boolean =
    activeCall === call && call.attemptId == id && CallControlPolicy.isCurrentOwnedCall(true, activeAttemptId, id)

  private fun ensureRecoveryLock(id: String, call: ManagedCall?): Boolean {
    if (CallAttemptWakeLock.acquire()) return true
    quarantine(id)
    if (call != null && CallControlPolicy.canRecoverExactCallAfterWakeLockFailure(activeCall === call, activeAttemptId == id && call.attemptId == id, ownershipUncertain)) deadlineIntent.requestRecovery()
    return false
  }

  private fun terminalFailure() {
    deadlineIntent.markTerminalFailure()
    quarantine()
  }

  private fun quarantine(attemptId: String? = activeAttemptId) {
    val attempt = ledger?.read()?.takeIf { it.attemptId == attemptId } ?: return
    if (attempt.state in setOf(CallAttemptLedger.DISPATCHING, CallAttemptLedger.ACTIVE, CallAttemptLedger.TERMINATING)) ledger?.markQuarantined(attempt.attemptId)
  }

  private fun failBeforeDispatch(id: String): Boolean {
    ledger?.markQuarantined(id)
    releaseCapacity()
    return false
  }

  private fun releaseCapacity() {
    scheduledCheck?.let(handler::removeCallbacks)
    scheduledCheck = null
    activeCall = null
    activeAttemptId = null
    ownershipUncertain = false
    deadlineIntent.reset()
    recoveryCount = 0
    nextRecoveryElapsedMs = 0L
    CallAttemptWakeLock.release()
  }

}
