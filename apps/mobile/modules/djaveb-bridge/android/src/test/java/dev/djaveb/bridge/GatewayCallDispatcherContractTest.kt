package dev.djaveb.bridge

internal object GatewayCallDispatcherContractTest {
  private const val NOW = 1_800_000_000_000L

  @JvmStatic
  fun main(args: Array<String>) {
    run()
  }

  fun run() {
    acceptsValidDialAndForwardsExactlyOnce()
    duplicateDialReacksWithoutSecondForward()
    rejectsExpiredAndStaleCommandsWithoutClaim()
    adoptsNewerSessionGeneration()
    routesEndCommandsToAcceptedDialsOnly()
    quarantineBlocksDialButNotEnd()
    busyAndNotReadyGates()
    rejectsSecondDialForTerminalRun()
    mapsEveryM20RejectionReason()
    m20UncertaintyQuarantines()
    publishesLifecycleOnlyFromObservedState()
    reconcilesReconnectFromDurableState()
    retriesTerminalReportsAcrossReconnect()
    requestsLocalStopOnLoss()
    reconcilesQuarantineOnlyWhenIdleAndSettled()
  }

  private fun acceptsValidDialAndForwardsExactlyOnce() {
    val fixture = newFixture()
    val result = fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    check(result == GatewayCallHandleResult.Stored("cmd_01", "accepted", null))
    check(fixture.controller.dialCalls == listOf(M21DialCommand("cmd_01", "run_01", NOW + 30_000, 3, "lease_01", 7)))
    check(fixture.controller.endCalls.isEmpty())
    check(fixture.store.find("cmd_01")?.outcome == "accepted")
    check(fixture.store.runLease("run_01") == GatewayRunLease("lease_01", 7))
    check(fixture.store.maxSessionGeneration() == 3)
    check(fixture.store.pendingAcks().size == 1)
    check(fixture.reportReadyCount == 1)
    val pending = fixture.dispatcher.pendingReportFields()
    check(pending.size == 1)
    check(pending[0]["type"] == "call_ack")
    check(pending[0]["sessionGeneration"] == 3)
    check(pending[0]["outcome"] == "accepted")
    check(pending[0]["observedState"] == "idle")
  }

  private fun duplicateDialReacksWithoutSecondForward() {
    val fixture = newFixture()
    fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    fixture.store.acknowledgeAck("cmd_01")
    check(fixture.store.pendingAcks().isEmpty())
    val duplicate = fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    check(duplicate is GatewayCallHandleResult.Duplicate)
    check(duplicate.record.outcome == "accepted")
    check(fixture.controller.dialCalls.size == 1)
    check(fixture.store.pendingAcks().size == 1)
    val conflicting = fixture.dispatcher.handleCommandFields(dialFields("cmd_01", "run_02"), readyInputs())
    check(conflicting is GatewayCallHandleResult.Duplicate)
    check(conflicting.record.runId == "run_01")
    check(fixture.controller.dialCalls.size == 1)
  }

  private fun rejectsExpiredAndStaleCommandsWithoutClaim() {
    val fixture = newFixture()
    val expired = fixture.dispatcher.handleCommandFields(dialFields(expiresAt = NOW), readyInputs())
    check(expired is GatewayCallHandleResult.ImmediateReject)
    check(expired.fields["outcome"] == "rejected_before_action")
    check(expired.fields["reasonCode"] == "EXPIRED")
    check(expired.fields["sessionGeneration"] == 3)
    check(fixture.store.find("cmd_01") == null)
    check(fixture.controller.dialCalls.isEmpty())
    check(fixture.store.pendingAcks().isEmpty())
    fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    val staleSession = fixture.dispatcher.handleCommandFields(dialFields("cmd_02", sessionGeneration = 2), readyInputs())
    check(staleSession is GatewayCallHandleResult.ImmediateReject)
    check(staleSession.fields["reasonCode"] == "STALE_SESSION")
    check(fixture.store.find("cmd_02") == null)
    val staleLease = fixture.dispatcher.handleCommandFields(dialFields("cmd_03", leaseGeneration = 6), readyInputs())
    check(staleLease is GatewayCallHandleResult.ImmediateReject)
    check(staleLease.fields["reasonCode"] == "STALE_LEASE")
    check(fixture.store.find("cmd_03") == null)
    val leaseIdMismatch = fixture.dispatcher.handleCommandFields(dialFields("cmd_04", leaseId = "lease_02"), readyInputs())
    check(leaseIdMismatch is GatewayCallHandleResult.ImmediateReject)
    check(leaseIdMismatch.fields["reasonCode"] == "STALE_LEASE")
    fixture.dispatcher.onConnectionOpened()
    val replayAfterReconnect = fixture.dispatcher.handleCommandFields(dialFields("cmd_05", sessionGeneration = 2), readyInputs())
    check(replayAfterReconnect is GatewayCallHandleResult.ImmediateReject)
    check(replayAfterReconnect.fields["reasonCode"] == "STALE_SESSION")
    check(fixture.store.maxSessionGeneration() == 3)
  }

  private fun adoptsNewerSessionGeneration() {
    val fixture = newFixture()
    fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    fixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "cmd_01", "run_01")
    fixture.dispatcher.handleObserved(M21ObservedCallState.DIALING, M21ObservedCallState.BUSY, NOW, "cmd_01", "run_01")
    fixture.dispatcher.handleObserved(M21ObservedCallState.BUSY, M21ObservedCallState.CLEANUP_CONFIRMED, NOW, "cmd_01", "run_01")
    val newer = fixture.dispatcher.handleCommandFields(
      dialFields("cmd_02", "run_02", sessionGeneration = 7, leaseId = "lease_02", leaseGeneration = 1),
      readyInputs(),
    )
    check(newer is GatewayCallHandleResult.Stored)
    check(fixture.store.maxSessionGeneration() == 7)
    check(fixture.store.runLease("run_02") == GatewayRunLease("lease_02", 1))
  }

  private fun routesEndCommandsToAcceptedDialsOnly() {
    val fixture = newFixture()
    val unknownRun = fixture.dispatcher.handleCommandFields(endFields("cmd_09", "run_99"), readyInputs())
    check(unknownRun == GatewayCallHandleResult.Stored("cmd_09", "rejected_before_action", "INVALID_TRANSITION"))
    check(fixture.controller.endCalls.isEmpty())
    check(fixture.store.find("cmd_09")?.outcome == "rejected_before_action")
    fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    val end = fixture.dispatcher.handleCommandFields(endFields(), readyInputs())
    check(end == GatewayCallHandleResult.Stored("cmd_02", "accepted", null))
    check(fixture.controller.endCalls == listOf(M21EndCommand("cmd_02", "run_01", M21EndCause.REMOTE_STOP, 3, "lease_01", 7)))
    val repeat = fixture.dispatcher.handleCommandFields(endFields(), readyInputs())
    check(repeat is GatewayCallHandleResult.Duplicate)
    check(fixture.controller.endCalls.size == 1)
  }

  private fun quarantineBlocksDialButNotEnd() {
    val fixture = newFixture()
    fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    fixture.store.setQuarantined(true)
    val dial = fixture.dispatcher.handleCommandFields(dialFields("cmd_03", "run_02", leaseId = "lease_02"), readyInputs())
    check(dial == GatewayCallHandleResult.Stored("cmd_03", "rejected_before_action", "QUARANTINED"))
    check(fixture.controller.dialCalls.size == 1)
    val end = fixture.dispatcher.handleCommandFields(endFields(), readyInputs())
    check(end == GatewayCallHandleResult.Stored("cmd_02", "accepted", null))
    check(fixture.controller.endCalls.size == 1)
  }

  private fun busyAndNotReadyGates() {
    val busyFixture = newFixture()
    busyFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    val second = busyFixture.dispatcher.handleCommandFields(dialFields("cmd_02", "run_02", leaseId = "lease_02"), readyInputs())
    check(second == GatewayCallHandleResult.Stored("cmd_02", "rejected_before_action", "BUSY_ACTIVE_CALL"))
    val idleFixture = newFixture()
    val offHook = idleFixture.dispatcher.handleCommandFields(dialFields(), readyInputs().copy(idleNoActiveCall = false))
    check(offHook == GatewayCallHandleResult.Stored("cmd_01", "rejected_before_action", "BUSY_ACTIVE_CALL"))
    val nullFixture = newFixture(controller = null)
    val noController = nullFixture.dispatcher.handleCommandFields(dialFields(), readyInputs().copy(controllerIdle = false))
    check(noController == GatewayCallHandleResult.Stored("cmd_01", "rejected_before_action", "NOT_READY"))
    val simFixture = newFixture()
    val noSim = simFixture.dispatcher.handleCommandFields(dialFields(), readyInputs().copy(simReady = false))
    check(noSim == GatewayCallHandleResult.Stored("cmd_01", "rejected_before_action", "NOT_READY"))
    check(simFixture.controller.dialCalls.isEmpty())
  }

  private fun rejectsSecondDialForTerminalRun() {
    val fixture = newFixture()
    fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "cmd_01", "run_01"))
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.DIALING, M21ObservedCallState.BUSY, NOW, "cmd_01", "run_01"))
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.BUSY, M21ObservedCallState.CLEANUP_CONFIRMED, NOW, "cmd_01", "run_01"))
    check(!fixture.store.hasInflightDial())
    val second = fixture.dispatcher.handleCommandFields(dialFields("cmd_02", "run_01"), readyInputs())
    check(second == GatewayCallHandleResult.Stored("cmd_02", "rejected_before_action", "INVALID_TRANSITION"))
    check(fixture.controller.dialCalls.size == 1)
  }

  private fun mapsEveryM20RejectionReason() {
    val cases = mapOf(
      M21RejectReason.NOT_READY to "NOT_READY",
      M21RejectReason.BUSY to "BUSY_ACTIVE_CALL",
      M21RejectReason.EXPIRED to "EXPIRED",
      M21RejectReason.STALE to "STALE_SESSION",
      M21RejectReason.INTERNAL to "M20_REJECTED",
    )
    for ((reason, code) in cases) {
      val fixture = newFixture()
      fixture.controller.dialResult = M21ControllerResult.RejectedBeforeAction(reason)
      val result = fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
      check(result == GatewayCallHandleResult.Stored("cmd_01", "rejected_before_action", code))
      check(fixture.store.runLease("run_01") == null)
      check(!fixture.store.isQuarantined())
    }
  }

  private fun m20UncertaintyQuarantines() {
    val throwFixture = newFixture()
    throwFixture.controller.dialThrows = true
    val thrown = throwFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    check(thrown == GatewayCallHandleResult.Stored("cmd_01", "ambiguous", null))
    check(throwFixture.store.isQuarantined())
    val ambiguousFixture = newFixture()
    ambiguousFixture.controller.dialResult = M21ControllerResult.Ambiguous
    val ambiguous = ambiguousFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    check(ambiguous == GatewayCallHandleResult.Stored("cmd_01", "ambiguous", null))
    check(ambiguousFixture.store.isQuarantined())
    val stateFixture = newFixture()
    stateFixture.controller.stateThrows = true
    stateFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    check(stateFixture.store.find("cmd_01")?.observedState == "ambiguous")
  }

  private fun publishesLifecycleOnlyFromObservedState() {
    val fixture = newFixture()
    fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    check(!fixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "cmd_99", "run_01"))
    check(!fixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "cmd_01", "run_02"))
    check(!fixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.ANSWERED, NOW, "cmd_01", "run_01"))
    check(!fixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "bad id", "run_01"))
    val rejectedFixture = newFixture()
    rejectedFixture.controller.dialResult = M21ControllerResult.RejectedBeforeAction(M21RejectReason.BUSY)
    rejectedFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    check(!rejectedFixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "cmd_01", "run_01"))
    check(rejectedFixture.store.pendingLifecycles().isEmpty())
    val ambiguousFixture = newFixture()
    ambiguousFixture.controller.dialResult = M21ControllerResult.Ambiguous
    ambiguousFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    check(ambiguousFixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "cmd_01", "run_01"))
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "cmd_01", "run_01"))
    check(!fixture.dispatcher.handleObserved(M21ObservedCallState.RINGING, M21ObservedCallState.ANSWERED, NOW, "cmd_01", "run_01"))
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.DIALING, M21ObservedCallState.RINGING, NOW + 1_000, "cmd_01", "run_01"))
    val pending = fixture.store.pendingLifecycles()
    check(pending.size == 2)
    check(pending[0].fromState == "idle" && pending[0].toState == "dialing" && pending[0].observedAtMs == NOW)
    check(pending[1].fromState == "dialing" && pending[1].toState == "ringing" && pending[1].observedAtMs == NOW + 1_000)
    fixture.dispatcher.handleObserved(M21ObservedCallState.RINGING, M21ObservedCallState.ANSWERED, NOW + 59_000, "cmd_01", "run_01")
    check(fixture.store.find("cmd_01")?.observedAtMs == NOW + 59_000)
    fixture.dispatcher.handleObserved(M21ObservedCallState.ANSWERED, M21ObservedCallState.TERMINATING, NOW + 500_000, "cmd_01", "run_01")
    check(fixture.store.find("cmd_01")?.observedAtMs == NOW)
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.TERMINATING, M21ObservedCallState.ENDED, NOW, "cmd_01", "run_01"))
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.ENDED, M21ObservedCallState.CLEANUP_UNCONFIRMED, NOW, "cmd_01", "run_01"))
    check(fixture.store.isQuarantined())
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.CLEANUP_UNCONFIRMED, M21ObservedCallState.CLEANUP_CONFIRMED, NOW, "cmd_01", "run_01"))
    check(!fixture.store.isQuarantined())
    check(!fixture.store.hasInflightDial())
  }

  private fun reconcilesReconnectFromDurableState() {
    val fixture = newFixture()
    val stranded = GatewayCallPolicy.parseCallCommand(dialFields("cmd_stranded")) ?: throw IllegalStateException("Fixture is invalid.")
    check(fixture.store.claim(stranded, NOW) == GatewayCallClaimResult.Claimed)
    fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    fixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "cmd_01", "run_01")
    val dialCallsBeforeReconnect = fixture.controller.dialCalls.size
    fixture.dispatcher.onConnectionOpened()
    check(fixture.store.find("cmd_stranded")?.outcome == "ambiguous")
    check(fixture.store.find("cmd_stranded")?.observedState == "ambiguous")
    check(fixture.store.find("cmd_01")?.outcome == "accepted")
    check(fixture.store.find("cmd_01")?.lastToState == null)
    check(fixture.store.pendingLifecycles().isEmpty())
    check(fixture.store.isQuarantined())
    check(fixture.controller.dialCalls.size == dialCallsBeforeReconnect)
    val pendingOutcomes = fixture.store.pendingAcks().associate { it.commandId to it.outcome }
    check(pendingOutcomes["cmd_stranded"] == "ambiguous")
    check(pendingOutcomes["cmd_01"] == "accepted")
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.ENDED, M21ObservedCallState.CLEANUP_CONFIRMED, NOW, "cmd_01", "run_01"))
    check(!fixture.store.isQuarantined())
  }

  private fun retriesTerminalReportsAcrossReconnect() {
    val fixture = newFixture()
    fixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    fixture.dispatcher.handleObserved(M21ObservedCallState.IDLE, M21ObservedCallState.DIALING, NOW, "cmd_01", "run_01")
    val pending = fixture.dispatcher.pendingReportFields()
    check(pending.size == 2)
    check(pending[0]["type"] == "call_ack")
    check(pending[1]["type"] == "call_lifecycle")
    check(pending[1]["fromState"] == "idle" && pending[1]["toState"] == "dialing")
    check(!fixture.dispatcher.handleReceiptFields(ackReceipt("cmd_01", false, "STALE_SESSION")))
    check(fixture.store.pendingAcks().size == 1)
    fixture.dispatcher.onConnectionOpened()
    fixture.dispatcher.handleCommandFields(dialFields("cmd_02", "run_02", sessionGeneration = 9, leaseId = "lease_02"), readyInputs())
    val refreshed = fixture.dispatcher.pendingReportFields().first { it["commandId"] == "cmd_01" }
    check(refreshed["sessionGeneration"] == 9)
    check(refreshed["leaseGeneration"] == 7)
    check(fixture.dispatcher.handleReceiptFields(ackReceipt("cmd_01", true, "OK")))
    check(fixture.store.pendingAcks().none { it.commandId == "cmd_01" })
    check(fixture.dispatcher.handleObserved(M21ObservedCallState.ENDED, M21ObservedCallState.CLEANUP_CONFIRMED, NOW, "cmd_01", "run_01"))
    check(fixture.store.pendingLifecycles().size == 1)
    check(!fixture.dispatcher.handleReceiptFields(lifecycleReceipt("cmd_01", false, "STALE_LEASE")))
    check(fixture.store.pendingLifecycles().size == 1)
    check(fixture.dispatcher.handleReceiptFields(lifecycleReceipt("cmd_01", false, "INVALID_TRANSITION")))
    check(fixture.store.pendingLifecycles().isEmpty())
    check(!fixture.dispatcher.handleReceiptFields(mapOf("type" to "call_ack_ack")))
    check(fixture.dispatcher.handleReceiptFields(ackReceipt("cmd_unknown", true, "OK")))
  }

  private fun requestsLocalStopOnLoss() {
    val closedFixture = newFixture()
    closedFixture.dispatcher.onConnectionClosed()
    check(closedFixture.controller.stopCalls.isEmpty())
    closedFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    closedFixture.dispatcher.onConnectionClosed()
    check(closedFixture.controller.stopCalls == listOf(M21LocalStopReason.HEARTBEAT_LOST))
    val tickFixture = newFixture()
    tickFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    tickFixture.dispatcher.onReadinessTick(readyInputs())
    check(tickFixture.controller.stopCalls.isEmpty())
    tickFixture.dispatcher.onReadinessTick(readyInputs().copy(cellularService = false))
    check(tickFixture.controller.stopCalls == listOf(M21LocalStopReason.READINESS_LOST))
    tickFixture.dispatcher.onReadinessTick(readyInputs().copy(cellularService = false))
    check(tickFixture.controller.stopCalls.size == 1)
    tickFixture.dispatcher.onReadinessTick(readyInputs())
    tickFixture.dispatcher.onReadinessTick(readyInputs().copy(simReady = false))
    check(tickFixture.controller.stopCalls.size == 2)
    val absentFixture = newFixture(controller = null)
    val stranded = GatewayCallPolicy.parseCallCommand(dialFields()) ?: throw IllegalStateException("Fixture is invalid.")
    check(absentFixture.store.claim(stranded, NOW) == GatewayCallClaimResult.Claimed)
    check(absentFixture.store.recordOutcome("cmd_01", "accepted", null, "dialing"))
    absentFixture.dispatcher.onReadinessTick(readyInputs())
    check(absentFixture.store.isQuarantined())
    val ambiguousStopFixture = newFixture()
    ambiguousStopFixture.controller.stopResult = M21ControllerResult.Ambiguous
    ambiguousStopFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    ambiguousStopFixture.dispatcher.onConnectionClosed()
    check(ambiguousStopFixture.store.isQuarantined())
  }

  private fun reconcilesQuarantineOnlyWhenIdleAndSettled() {
    val clearFixture = newFixture()
    clearFixture.store.setQuarantined(true)
    check(clearFixture.dispatcher.reconcile())
    check(!clearFixture.store.isQuarantined())
    val idleFixture = newFixture()
    check(idleFixture.dispatcher.reconcile())
    val busyControllerFixture = newFixture()
    busyControllerFixture.controller.observedState = M21ObservedCallState.DIALING
    busyControllerFixture.store.setQuarantined(true)
    check(!busyControllerFixture.dispatcher.reconcile())
    check(busyControllerFixture.store.isQuarantined())
    val inflightFixture = newFixture()
    inflightFixture.dispatcher.handleCommandFields(dialFields(), readyInputs())
    inflightFixture.store.setQuarantined(true)
    check(!inflightFixture.dispatcher.reconcile())
    val absentFixture = newFixture(controller = null)
    absentFixture.store.setQuarantined(true)
    check(!absentFixture.dispatcher.reconcile())
  }

  private class Fixture(
    val store: FakeGatewayCallStore,
    val controller: FakeM20CallController,
    provideNullController: Boolean,
  ) {
    var reportReadyCount = 0
    val dispatcher = GatewayCallDispatcher(
      store,
      { if (provideNullController) null else controller },
      { NOW },
      false,
    ) { reportReadyCount += 1 }
  }

  private fun newFixture(controller: FakeM20CallController? = FakeM20CallController()): Fixture =
    Fixture(FakeGatewayCallStore(), controller ?: FakeM20CallController(), controller == null)

  private fun readyInputs(): GatewayCallReadinessInputs = GatewayCallReadinessInputs(
    shizukuReady = true,
    simReady = true,
    cellularService = true,
    idleNoActiveCall = true,
    controllerIdle = true,
    quarantined = false,
  )

  private fun dialFields(
    commandId: String = "cmd_01",
    runId: String = "run_01",
    expiresAt: Long = NOW + 30_000,
    sessionGeneration: Int = 3,
    leaseId: String = "lease_01",
    leaseGeneration: Int = 7,
  ): Map<String, Any?> = linkedMapOf(
    "type" to "call_command",
    "protocolVersion" to 1,
    "command" to "dial",
    "commandId" to commandId,
    "runId" to runId,
    "expiresAt" to expiresAt,
    "sessionGeneration" to sessionGeneration,
    "leaseId" to leaseId,
    "leaseGeneration" to leaseGeneration,
  )

  private fun endFields(commandId: String = "cmd_02", runId: String = "run_01"): Map<String, Any?> = linkedMapOf(
    "type" to "call_command",
    "protocolVersion" to 1,
    "command" to "end",
    "commandId" to commandId,
    "runId" to runId,
    "expiresAt" to NOW + 30_000,
    "sessionGeneration" to 3,
    "leaseId" to "lease_01",
    "leaseGeneration" to 7,
    "endCause" to "REMOTE_STOP",
  )

  private fun ackReceipt(commandId: String, recorded: Boolean, reason: String?): Map<String, Any?> = linkedMapOf<String, Any?>(
    "type" to "call_ack_ack",
    "protocolVersion" to 1,
    "commandId" to commandId,
    "recorded" to recorded,
  ).also { fields -> if (reason != null) fields["reason"] = reason }

  private fun lifecycleReceipt(commandId: String, recorded: Boolean, reason: String?): Map<String, Any?> = linkedMapOf<String, Any?>(
    "type" to "call_lifecycle_ack",
    "protocolVersion" to 1,
    "commandId" to commandId,
    "recorded" to recorded,
  ).also { fields -> if (reason != null) fields["reason"] = reason }
}
