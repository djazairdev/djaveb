package dev.djaveb.bridge

internal object GatewayCallPolicyContractTest {
  private const val NOW = 1_800_000_000_000L

  @JvmStatic
  fun main(args: Array<String>) {
    run()
  }

  fun run() {
    validatesWellFormedDialAndEndCommands()
    rejectsMalformedCommandShapes()
    enforcesTheFrozenTransitionTable()
    mapsControllerResultsAndObservedStates()
    buildsVersionedMessages()
    checksSessionAndLeaseFreshness()
    parsesReportReceipts()
  }

  private fun validatesWellFormedDialAndEndCommands() {
    val dial = GatewayCallPolicy.parseCallCommand(validDialFields())
    check(dial == GatewayCallCommand("dial", "cmd_01", "run_01", NOW + 30_000, 3, "lease_01", 7, null))
    val end = GatewayCallPolicy.parseCallCommand(validEndFields())
    check(end == GatewayCallCommand("end", "cmd_02", "run_01", NOW + 30_000, 3, "lease_01", 7, "REMOTE_STOP"))
    check(GatewayCallPolicy.parseCallCommand(validEndFields("RUN_CANCELLED"))?.endCause == "RUN_CANCELLED")
    check(GatewayCallPolicy.parseCallCommand(validEndFields("LEASE_LOST"))?.endCause == "LEASE_LOST")
    check(GatewayCallPolicy.isValidIdentifier("a"))
    check(GatewayCallPolicy.isValidIdentifier("A0-_".plus("x".repeat(124))))
    check(!GatewayCallPolicy.isValidIdentifier(""))
    check(!GatewayCallPolicy.isValidIdentifier("-lead"))
    check(!GatewayCallPolicy.isValidIdentifier("with space"))
    check(!GatewayCallPolicy.isValidIdentifier("x".repeat(129)))
  }

  private fun rejectsMalformedCommandShapes() {
    check(GatewayCallPolicy.parseCallCommand(validDialFields() - "leaseId") == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("destination" to "+213555123456")) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("type" to "sms_send")) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("protocolVersion" to 2)) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() - "protocolVersion") == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("protocolVersion" to 1.0)) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("command" to "ring")) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("commandId" to "")) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("runId" to "bad id")) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("expiresAt" to 0)) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("expiresAt" to -5)) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("expiresAt" to 12.5)) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("expiresAt" to NOW.toString())) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("sessionGeneration" to 0)) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("sessionGeneration" to 3.0)) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("leaseGeneration" to 0)) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("leaseGeneration" to Int.MAX_VALUE.toLong() + 1)) == null)
    check(GatewayCallPolicy.parseCallCommand(validDialFields() + ("endCause" to "REMOTE_STOP")) == null)
    check(GatewayCallPolicy.parseCallCommand(validEndFields() - "endCause") == null)
    check(GatewayCallPolicy.parseCallCommand(validEndFields("HANGUP_NOW")) == null)
    check(GatewayCallPolicy.parseCallCommand(mapOf("type" to "call_command")) == null)
  }

  private fun enforcesTheFrozenTransitionTable() {
    val allowed = mapOf(
      "idle" to setOf("dialing", "failed"),
      "dialing" to setOf("ringing", "busy", "unanswered", "failed", "ambiguous"),
      "ringing" to setOf("answered", "busy", "unanswered", "failed", "ambiguous"),
      "answered" to setOf("terminating"),
      "busy" to setOf("cleanup_confirmed", "cleanup_unconfirmed"),
      "unanswered" to setOf("cleanup_confirmed", "cleanup_unconfirmed"),
      "failed" to setOf("cleanup_confirmed", "cleanup_unconfirmed"),
      "terminating" to setOf("ended", "cleanup_unconfirmed", "ambiguous"),
      "ended" to setOf("cleanup_confirmed", "cleanup_unconfirmed"),
      "ambiguous" to setOf("cleanup_confirmed", "cleanup_unconfirmed", "quarantined"),
      "cleanup_unconfirmed" to setOf("quarantined", "cleanup_confirmed"),
      "quarantined" to emptySet(),
      "cleanup_confirmed" to emptySet(),
    )
    check(GatewayCallPolicy.lifecycleTransitions == allowed)
    for ((from, targets) in allowed) {
      for (to in targets) {
        check(GatewayCallPolicy.isAllowedTransition(from, to))
      }
      for (to in GatewayCallPolicy.deviceStates) {
        if (!targets.contains(to)) check(!GatewayCallPolicy.isAllowedTransition(from, to))
      }
    }
    check(!GatewayCallPolicy.isAllowedTransition("answered", "ended"))
    check(!GatewayCallPolicy.isAllowedTransition("idle", "answered"))
    check(!GatewayCallPolicy.isAllowedTransition("dialing", "ended"))
    check(!GatewayCallPolicy.isAllowedTransition("idle", "idle"))
    check(!GatewayCallPolicy.isAllowedTransition("unknown", "idle"))
    check(GatewayCallPolicy.callOverStates == setOf("cleanup_confirmed", "cleanup_unconfirmed", "quarantined"))
  }

  private fun mapsControllerResultsAndObservedStates() {
    check(GatewayCallPolicy.mapControllerRejection(M21RejectReason.NOT_READY) == "NOT_READY")
    check(GatewayCallPolicy.mapControllerRejection(M21RejectReason.BUSY) == "BUSY_ACTIVE_CALL")
    check(GatewayCallPolicy.mapControllerRejection(M21RejectReason.EXPIRED) == "EXPIRED")
    check(GatewayCallPolicy.mapControllerRejection(M21RejectReason.STALE) == "STALE_SESSION")
    check(GatewayCallPolicy.mapControllerRejection(M21RejectReason.INTERNAL) == "M20_REJECTED")
    check(M21RejectReason.entries.size == 5)
    val observed = mapOf(
      M21ObservedCallState.IDLE to "idle",
      M21ObservedCallState.DIALING to "dialing",
      M21ObservedCallState.RINGING to "ringing",
      M21ObservedCallState.ANSWERED to "answered",
      M21ObservedCallState.BUSY to "busy",
      M21ObservedCallState.UNANSWERED to "unanswered",
      M21ObservedCallState.TERMINATING to "terminating",
      M21ObservedCallState.ENDED to "ended",
      M21ObservedCallState.CLEANUP_CONFIRMED to "cleanup_confirmed",
      M21ObservedCallState.CLEANUP_UNCONFIRMED to "cleanup_unconfirmed",
    )
    check(M21ObservedCallState.entries.size == 10)
    for ((state, wire) in observed) {
      check(GatewayCallPolicy.mapObservedState(state) == wire)
      check(GatewayCallPolicy.deviceStates.contains(wire))
    }
    check(GatewayCallPolicy.parseEndCause("REMOTE_STOP") == M21EndCause.REMOTE_STOP)
    check(GatewayCallPolicy.parseEndCause("RUN_CANCELLED") == M21EndCause.RUN_CANCELLED)
    check(GatewayCallPolicy.parseEndCause("LEASE_LOST") == M21EndCause.LEASE_LOST)
    check(GatewayCallPolicy.parseEndCause("OTHER") == null)
    check(GatewayCallPolicy.mapEndCause(M21EndCause.LEASE_LOST) == "LEASE_LOST")
  }

  private fun buildsVersionedMessages() {
    val readiness = GatewayCallPolicy.callReadinessFields(9, readyInputs())
    check(readiness == linkedMapOf<String, Any?>(
      "type" to "call_readiness",
      "protocolVersion" to 1,
      "sequence" to 9L,
      "shizukuReady" to true,
      "simReady" to true,
      "cellularService" to true,
      "idleNoActiveCall" to true,
      "controllerIdle" to true,
      "quarantined" to false,
    ))
    check(readiness.keys == GatewayCallPolicy.readinessKeys)
    check(GatewayCallPolicy.isCallReady(readyInputs()))
    check(!GatewayCallPolicy.isCallReady(readyInputs().copy(shizukuReady = false)))
    check(!GatewayCallPolicy.isCallReady(readyInputs().copy(simReady = false)))
    check(!GatewayCallPolicy.isCallReady(readyInputs().copy(cellularService = false)))
    check(!GatewayCallPolicy.isCallReady(readyInputs().copy(idleNoActiveCall = false)))
    check(!GatewayCallPolicy.isCallReady(readyInputs().copy(controllerIdle = false)))
    check(!GatewayCallPolicy.isCallReady(readyInputs().copy(quarantined = true)))
    val accepted = GatewayCallPolicy.callAckFields("cmd_01", "run_01", "lease_01", 7, 3, "accepted", null, "idle")
    check(accepted["outcome"] == "accepted")
    check(!accepted.containsKey("reasonCode"))
    check(accepted.keys == GatewayCallPolicy.ackKeys)
    val rejected = GatewayCallPolicy.callAckFields("cmd_01", "run_01", "lease_01", 7, 3, "rejected_before_action", "EXPIRED", "idle")
    check(rejected["reasonCode"] == "EXPIRED")
    check(rejected.keys == GatewayCallPolicy.ackKeysWithReason)
    check(GatewayCallPolicy.rejectReasons.size == 10)
    check(runCatching { GatewayCallPolicy.callAckFields("c", "r", "l", 1, 1, "accepted", "EXPIRED", "idle") }.isFailure)
    check(runCatching { GatewayCallPolicy.callAckFields("c", "r", "l", 1, 1, "rejected_before_action", null, "idle") }.isFailure)
    check(runCatching { GatewayCallPolicy.callAckFields("c", "r", "l", 1, 1, "rejected_before_action", "NOPE", "idle") }.isFailure)
    check(runCatching { GatewayCallPolicy.callAckFields("c", "r", "l", 1, 1, "maybe", null, "idle") }.isFailure)
    val lifecycle = GatewayCallPolicy.callLifecycleFields("cmd_01", "run_01", "lease_01", 7, 3, "dialing", "ringing", NOW)
    check(lifecycle["fromState"] == "dialing")
    check(lifecycle["toState"] == "ringing")
    check(lifecycle.keys == GatewayCallPolicy.lifecycleKeys)
    check(runCatching { GatewayCallPolicy.callLifecycleFields("c", "r", "l", 1, 1, "answered", "ended", NOW) }.isFailure)
    check(runCatching { GatewayCallPolicy.callLifecycleFields("c", "r", "l", 1, 1, "idle", "dialing", -1) }.isFailure)
  }

  private fun checksSessionAndLeaseFreshness() {
    check(GatewayCallPolicy.checkSessionGeneration(3, null, 0) == GatewaySessionCheck.ESTABLISH)
    check(GatewayCallPolicy.checkSessionGeneration(5, null, 5) == GatewaySessionCheck.ESTABLISH)
    check(GatewayCallPolicy.checkSessionGeneration(4, null, 5) == GatewaySessionCheck.STALE)
    check(GatewayCallPolicy.checkSessionGeneration(5, 5, 5) == GatewaySessionCheck.CURRENT)
    check(GatewayCallPolicy.checkSessionGeneration(4, 5, 5) == GatewaySessionCheck.STALE)
    check(GatewayCallPolicy.checkSessionGeneration(6, 5, 5) == GatewaySessionCheck.ADOPT_NEWER)
    check(GatewayCallPolicy.checkLease("lease_01", 7, null) == GatewayLeaseCheck.UNKNOWN_RUN)
    check(GatewayCallPolicy.checkLease("lease_01", 7, GatewayRunLease("lease_01", 7)) == GatewayLeaseCheck.CURRENT)
    check(GatewayCallPolicy.checkLease("lease_02", 7, GatewayRunLease("lease_01", 7)) == GatewayLeaseCheck.STALE)
    check(GatewayCallPolicy.checkLease("lease_01", 6, GatewayRunLease("lease_01", 7)) == GatewayLeaseCheck.STALE)
    check(GatewayCallPolicy.checkLease("lease_02", 8, GatewayRunLease("lease_01", 7)) == GatewayLeaseCheck.NEWER)
    check(GatewayCallPolicy.isTerminalRejection("OK"))
    check(GatewayCallPolicy.isTerminalRejection("CONFLICT"))
    check(GatewayCallPolicy.isTerminalRejection("INVALID_TRANSITION"))
    check(GatewayCallPolicy.isTerminalRejection("UNKNOWN_COMMAND"))
    check(GatewayCallPolicy.isTerminalRejection("SCOPE_MISMATCH"))
    check(!GatewayCallPolicy.isTerminalRejection("STALE_SESSION"))
    check(!GatewayCallPolicy.isTerminalRejection("STALE_LEASE"))
    check(!GatewayCallPolicy.isTerminalRejection(null))
  }

  private fun parsesReportReceipts() {
    val ack = GatewayCallPolicy.parseReportReceipt(
      mapOf("type" to "call_ack_ack", "protocolVersion" to 1, "commandId" to "cmd_01", "recorded" to true, "reason" to "OK"),
    )
    check(ack == GatewayCallReportReceipt("call_ack_ack", "cmd_01", true, "OK"))
    val lifecycle = GatewayCallPolicy.parseReportReceipt(
      mapOf("type" to "call_lifecycle_ack", "protocolVersion" to 1, "commandId" to "cmd_01", "recorded" to false, "reason" to "STALE_SESSION"),
    )
    check(lifecycle == GatewayCallReportReceipt("call_lifecycle_ack", "cmd_01", false, "STALE_SESSION"))
    check(GatewayCallPolicy.parseReportReceipt(
      mapOf("type" to "call_ack_ack", "protocolVersion" to 1, "commandId" to "cmd_01", "recorded" to true),
    )?.reason == null)
    check(GatewayCallPolicy.parseReportReceipt(
      mapOf("type" to "call_ack_ack", "protocolVersion" to 1, "commandId" to "cmd_01", "recorded" to true, "reason" to "BOGUS"),
    ) == null)
    check(GatewayCallPolicy.parseReportReceipt(
      mapOf("type" to "sms_receipt_ack", "protocolVersion" to 1, "commandId" to "cmd_01", "recorded" to true),
    ) == null)
    check(GatewayCallPolicy.parseReportReceipt(
      mapOf("type" to "call_ack_ack", "protocolVersion" to 1, "commandId" to "cmd_01"),
    ) == null)
    check(GatewayCallPolicy.parseReportReceipt(
      mapOf("type" to "call_ack_ack", "protocolVersion" to 1, "commandId" to "cmd_01", "recorded" to "yes"),
    ) == null)
  }

  private fun readyInputs(): GatewayCallReadinessInputs = GatewayCallReadinessInputs(
    shizukuReady = true,
    simReady = true,
    cellularService = true,
    idleNoActiveCall = true,
    controllerIdle = true,
    quarantined = false,
  )

  private fun validDialFields(): Map<String, Any?> = linkedMapOf(
    "type" to "call_command",
    "protocolVersion" to 1,
    "command" to "dial",
    "commandId" to "cmd_01",
    "runId" to "run_01",
    "expiresAt" to NOW + 30_000,
    "sessionGeneration" to 3,
    "leaseId" to "lease_01",
    "leaseGeneration" to 7,
  )

  private fun validEndFields(cause: String = "REMOTE_STOP"): Map<String, Any?> = linkedMapOf(
    "type" to "call_command",
    "protocolVersion" to 1,
    "command" to "end",
    "commandId" to "cmd_02",
    "runId" to "run_01",
    "expiresAt" to NOW + 30_000,
    "sessionGeneration" to 3,
    "leaseId" to "lease_01",
    "leaseGeneration" to 7,
    "endCause" to cause,
  )
}
