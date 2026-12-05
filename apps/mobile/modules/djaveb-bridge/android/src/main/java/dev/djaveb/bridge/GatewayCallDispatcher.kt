package dev.djaveb.bridge

import org.json.JSONObject

internal object M21CallControllerBinding {
  @Volatile var controller: M20CallController? = null
  @Volatile var lifecycleSink: M21CallLifecycleSink? = null
}

internal sealed interface GatewayCallHandleResult {
  data object Dropped : GatewayCallHandleResult
  data class ImmediateReject(val fields: Map<String, Any?>) : GatewayCallHandleResult
  data class Stored(val commandId: String, val outcome: String, val reasonCode: String?) : GatewayCallHandleResult
  data class Duplicate(val record: GatewayCallRecord) : GatewayCallHandleResult
}

internal class GatewayCallDispatcher(
  private val store: GatewayCallStore,
  private val controllerProvider: () -> M20CallController?,
  private val clockMs: () -> Long,
  private val debugLoggingEnabled: Boolean,
  private val onReportReady: () -> Unit,
) : M21CallLifecycleSink {
  private var expectedSessionGeneration: Int? = null
  private var readinessLossStopArmed = true

  fun onConnectionOpened() {
    expectedSessionGeneration = null
    readinessLossStopArmed = true
    store.recoverUnfinished()
    onReportReady()
  }

  fun onConnectionClosed() {
    if (!store.hasInflightDial()) return
    requestLocalStop(M21LocalStopReason.HEARTBEAT_LOST)
  }

  fun onReadinessTick(readiness: GatewayCallReadinessInputs) {
    if (!store.hasInflightDial()) {
      readinessLossStopArmed = true
      return
    }
    val controller = runCatching { controllerProvider() }.getOrNull()
    if (controller == null) {
      store.setQuarantined(true)
      return
    }
    val linkReady = readiness.shizukuReady && readiness.simReady && readiness.cellularService
    if (linkReady) {
      readinessLossStopArmed = true
      return
    }
    if (!readinessLossStopArmed) return
    readinessLossStopArmed = false
    requestLocalStop(M21LocalStopReason.READINESS_LOST)
  }

  fun reconcile(): Boolean {
    if (!store.isQuarantined()) return true
    val controller = runCatching { controllerProvider() }.getOrNull() ?: return false
    val idle = runCatching { controller.currentObservedState == M21ObservedCallState.IDLE }.getOrDefault(false)
    if (!idle || store.hasInflightDial()) return false
    store.setQuarantined(false)
    return true
  }

  fun hasInflightCall(): Boolean = store.hasInflightDial()

  fun receive(message: String, readiness: GatewayCallReadinessInputs): GatewayCallHandleResult {
    val fields = try {
      jsonFields(message)
    } catch (_: Exception) {
      return GatewayCallHandleResult.Dropped
    }
    if (fields["type"] != GatewayCallPolicy.TYPE_COMMAND) return GatewayCallHandleResult.Dropped
    return handleCommandFields(fields, readiness)
  }

  fun handleCommandFields(fields: Map<String, Any?>, readiness: GatewayCallReadinessInputs): GatewayCallHandleResult {
    val command = GatewayCallPolicy.parseCallCommand(fields) ?: return GatewayCallHandleResult.Dropped
    when (GatewayCallPolicy.checkSessionGeneration(command.sessionGeneration, expectedSessionGeneration, store.maxSessionGeneration())) {
      GatewaySessionCheck.STALE -> return immediateReject(command, "STALE_SESSION")
      GatewaySessionCheck.ESTABLISH, GatewaySessionCheck.ADOPT_NEWER -> {
        expectedSessionGeneration = command.sessionGeneration
        store.updateMaxSessionGeneration(command.sessionGeneration)
      }
      GatewaySessionCheck.CURRENT -> {}
    }
    when (GatewayCallPolicy.checkLease(command.leaseId, command.leaseGeneration, store.runLease(command.runId))) {
      GatewayLeaseCheck.STALE -> return immediateReject(command, "STALE_LEASE")
      GatewayLeaseCheck.UNKNOWN_RUN, GatewayLeaseCheck.CURRENT, GatewayLeaseCheck.NEWER -> {}
    }
    if (command.expiresAtMs <= clockMs()) return immediateReject(command, "EXPIRED")
    when (val claim = store.claim(command, clockMs())) {
      is GatewayCallClaimResult.Duplicate -> {
        if (claim.record.outcome != null) store.requeueAck(command.commandId)
        onReportReady()
        return GatewayCallHandleResult.Duplicate(claim.record)
      }
      GatewayCallClaimResult.Claimed -> {}
    }
    if (command.kind == GatewayCallPolicy.KIND_DIAL) {
      if (store.isQuarantined()) return storeReject(command, "QUARANTINED")
      if (!readiness.idleNoActiveCall || store.hasInflightDial()) return storeReject(command, "BUSY_ACTIVE_CALL")
      if (store.acceptedDialForRun(command.runId) != null) return storeReject(command, "INVALID_TRANSITION")
      if (!readiness.shizukuReady || !readiness.simReady || !readiness.cellularService || !readiness.controllerIdle) {
        return storeReject(command, "NOT_READY")
      }
    } else {
      if (store.acceptedDialForRun(command.runId) == null) return storeReject(command, "INVALID_TRANSITION")
    }
    val controller = runCatching { controllerProvider() }.getOrNull() ?: return storeReject(command, "NOT_READY")
    val result = try {
      if (command.kind == GatewayCallPolicy.KIND_DIAL) {
        controller.handleDial(
          M21DialCommand(command.commandId, command.runId, command.expiresAtMs, command.sessionGeneration, command.leaseId, command.leaseGeneration),
        )
      } else {
        val cause = GatewayCallPolicy.parseEndCause(requireNotNull(command.endCause)) ?: return storeReject(command, "INVALID_TRANSITION")
        controller.handleEnd(
          M21EndCommand(command.commandId, command.runId, cause, command.sessionGeneration, command.leaseId, command.leaseGeneration),
        )
      }
    } catch (_: Exception) {
      M21ControllerResult.Ambiguous
    }
    return when (result) {
      M21ControllerResult.Accepted -> {
        store.recordOutcome(command.commandId, GatewayCallPolicy.OUTCOME_ACCEPTED, null, currentObservedState())
        adoptLeaseIfNewer(command)
        onReportReady()
        GatewayCallHandleResult.Stored(command.commandId, GatewayCallPolicy.OUTCOME_ACCEPTED, null)
      }
      is M21ControllerResult.RejectedBeforeAction -> {
        val reason = GatewayCallPolicy.mapControllerRejection(result.reason)
        store.recordOutcome(command.commandId, GatewayCallPolicy.OUTCOME_REJECTED, reason, currentObservedState())
        onReportReady()
        GatewayCallHandleResult.Stored(command.commandId, GatewayCallPolicy.OUTCOME_REJECTED, reason)
      }
      M21ControllerResult.Ambiguous -> {
        store.recordOutcome(command.commandId, GatewayCallPolicy.OUTCOME_AMBIGUOUS, null, "ambiguous")
        store.setQuarantined(true)
        onReportReady()
        GatewayCallHandleResult.Stored(command.commandId, GatewayCallPolicy.OUTCOME_AMBIGUOUS, null)
      }
    }
  }

  fun receiveReceipt(message: String): Boolean {
    val fields = try {
      jsonFields(message)
    } catch (_: Exception) {
      return false
    }
    return handleReceiptFields(fields)
  }

  fun handleReceiptFields(fields: Map<String, Any?>): Boolean {
    val receipt = GatewayCallPolicy.parseReportReceipt(fields) ?: return false
    val drained = receipt.recorded || GatewayCallPolicy.isTerminalRejection(receipt.reason)
    if (drained) {
      if (receipt.kind == GatewayCallPolicy.TYPE_ACK_ACK) store.acknowledgeAck(receipt.commandId)
      else store.acknowledgeLifecycle(receipt.commandId)
    }
    GatewayDebugLog.debug(debugLoggingEnabled, "call_report_receipt command=${receipt.commandId} recorded=${receipt.recorded}")
    return drained
  }

  fun pendingReportFields(): List<Map<String, Any?>> {
    val sessionGeneration = expectedSessionGeneration
    val reports = mutableListOf<Map<String, Any?>>()
    for (ack in store.pendingAcks()) {
      reports.add(
        GatewayCallPolicy.callAckFields(
          ack.commandId, ack.runId, ack.leaseId, ack.leaseGeneration,
          sessionGeneration ?: ack.sessionGeneration, ack.outcome, ack.reasonCode, ack.observedState,
        ),
      )
    }
    for (report in store.pendingLifecycles()) {
      reports.add(
        GatewayCallPolicy.callLifecycleFields(
          report.commandId, report.runId, report.leaseId, report.leaseGeneration,
          sessionGeneration ?: report.sessionGeneration, report.fromState, report.toState, report.observedAtMs,
        ),
      )
    }
    return reports
  }

  override fun onObserved(
    from: M21ObservedCallState,
    to: M21ObservedCallState,
    observedAtMs: Long,
    commandId: String,
    runId: String,
  ) {
    handleObserved(from, to, observedAtMs, commandId, runId)
  }

  fun handleObserved(
    from: M21ObservedCallState,
    to: M21ObservedCallState,
    observedAtMs: Long,
    commandId: String,
    runId: String,
  ): Boolean {
    if (!GatewayCallPolicy.isValidIdentifier(commandId) || !GatewayCallPolicy.isValidIdentifier(runId)) return false
    val record = store.find(commandId) ?: return false
    if (record.runId != runId) return false
    if (record.outcome != GatewayCallPolicy.OUTCOME_ACCEPTED && record.outcome != GatewayCallPolicy.OUTCOME_AMBIGUOUS) return false
    val fromState = GatewayCallPolicy.mapObservedState(from)
    val toState = GatewayCallPolicy.mapObservedState(to)
    if (!GatewayCallPolicy.isAllowedTransition(fromState, toState)) return false
    if (record.lastToState != null && record.lastToState != fromState) return false
    val now = clockMs()
    val observedAt = if (observedAtMs > 0 && observedAtMs <= now + OBSERVED_AT_SKEW_MS) observedAtMs else now
    if (!store.recordLifecycle(commandId, fromState, toState, observedAt)) return false
    if (toState == "cleanup_unconfirmed") store.setQuarantined(true)
    if (toState == "cleanup_confirmed") store.setQuarantined(false)
    onReportReady()
    return true
  }

  private fun requestLocalStop(reason: M21LocalStopReason): M21ControllerResult? {
    val controller = runCatching { controllerProvider() }.getOrNull()
    if (controller == null) {
      store.setQuarantined(true)
      return null
    }
    val result = try {
      controller.requestLocalStop(reason)
    } catch (_: Exception) {
      M21ControllerResult.Ambiguous
    }
    if (result == M21ControllerResult.Ambiguous) store.setQuarantined(true)
    GatewayDebugLog.debug(debugLoggingEnabled, "call_local_stop reason=${reason.name} result=${resultName(result)}")
    return result
  }

  private fun immediateReject(command: GatewayCallCommand, reason: String): GatewayCallHandleResult {
    val fields = GatewayCallPolicy.callAckFields(
      command.commandId, command.runId, command.leaseId, command.leaseGeneration,
      command.sessionGeneration, GatewayCallPolicy.OUTCOME_REJECTED, reason, currentObservedState(),
    )
    return GatewayCallHandleResult.ImmediateReject(fields)
  }

  private fun storeReject(command: GatewayCallCommand, reason: String): GatewayCallHandleResult {
    store.recordOutcome(command.commandId, GatewayCallPolicy.OUTCOME_REJECTED, reason, currentObservedState())
    onReportReady()
    return GatewayCallHandleResult.Stored(command.commandId, GatewayCallPolicy.OUTCOME_REJECTED, reason)
  }

  private fun adoptLeaseIfNewer(command: GatewayCallCommand) {
    val stored = store.runLease(command.runId)
    if (stored == null || command.leaseGeneration > stored.leaseGeneration) {
      store.storeRunLease(command.runId, command.leaseId, command.leaseGeneration)
    }
  }

  private fun currentObservedState(): String {
    val controller = runCatching { controllerProvider() }.getOrNull() ?: return "idle"
    return runCatching { GatewayCallPolicy.mapObservedState(controller.currentObservedState) }.getOrDefault("ambiguous")
  }

  private fun resultName(result: M21ControllerResult): String = when (result) {
    M21ControllerResult.Accepted -> "accepted"
    is M21ControllerResult.RejectedBeforeAction -> "rejected"
    M21ControllerResult.Ambiguous -> "ambiguous"
  }

  private fun jsonFields(message: String): Map<String, Any?> {
    val envelope = JSONObject(message)
    return envelope.keys().asSequence().toSet().associateWith { envelope.get(it) }
  }

  private companion object {
    const val OBSERVED_AT_SKEW_MS = 60_000L
  }
}
