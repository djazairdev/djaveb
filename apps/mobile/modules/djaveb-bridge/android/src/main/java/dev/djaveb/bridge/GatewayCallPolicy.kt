package dev.djaveb.bridge

internal data class GatewayCallCommand(
  val kind: String,
  val commandId: String,
  val runId: String,
  val expiresAtMs: Long,
  val sessionGeneration: Int,
  val leaseId: String,
  val leaseGeneration: Int,
  val endCause: String?,
)

internal data class GatewayCallReportReceipt(
  val kind: String,
  val commandId: String,
  val recorded: Boolean,
  val reason: String?,
)

internal data class GatewayRunLease(
  val leaseId: String,
  val leaseGeneration: Int,
)

internal enum class GatewaySessionCheck {
  CURRENT,
  ESTABLISH,
  ADOPT_NEWER,
  STALE,
}

internal enum class GatewayLeaseCheck {
  UNKNOWN_RUN,
  CURRENT,
  NEWER,
  STALE,
}

internal object GatewayCallPolicy {
  const val PROTOCOL_VERSION = 1
  const val TYPE_COMMAND = "call_command"
  const val TYPE_READINESS = "call_readiness"
  const val TYPE_ACK = "call_ack"
  const val TYPE_LIFECYCLE = "call_lifecycle"
  const val TYPE_READINESS_ACK = "call_readiness_ack"
  const val TYPE_ACK_ACK = "call_ack_ack"
  const val TYPE_LIFECYCLE_ACK = "call_lifecycle_ack"
  const val KIND_DIAL = "dial"
  const val KIND_END = "end"
  const val OUTCOME_ACCEPTED = "accepted"
  const val OUTCOME_REJECTED = "rejected_before_action"
  const val OUTCOME_AMBIGUOUS = "ambiguous"
  const val MAX_MESSAGE_LENGTH = 512

  val dialCommandKeys = setOf(
    "type", "protocolVersion", "command", "commandId", "runId",
    "expiresAt", "sessionGeneration", "leaseId", "leaseGeneration",
  )
  val endCommandKeys = setOf(
    "type", "protocolVersion", "command", "commandId", "runId",
    "expiresAt", "sessionGeneration", "leaseId", "leaseGeneration", "endCause",
  )
  val readinessKeys = setOf(
    "type", "protocolVersion", "sequence", "shizukuReady", "simReady",
    "cellularService", "idleNoActiveCall", "controllerIdle", "quarantined",
  )
  val ackKeys = setOf(
    "type", "protocolVersion", "commandId", "runId", "leaseId",
    "leaseGeneration", "sessionGeneration", "outcome", "observedState",
  )
  val ackKeysWithReason = ackKeys + "reasonCode"
  val lifecycleKeys = setOf(
    "type", "protocolVersion", "commandId", "runId", "leaseId",
    "leaseGeneration", "sessionGeneration", "fromState", "toState", "observedAt",
  )
  val reportAckKeys = setOf("type", "protocolVersion", "commandId", "recorded")
  val reportAckKeysWithReason = reportAckKeys + "reason"

  val endCauses = setOf("REMOTE_STOP", "RUN_CANCELLED", "LEASE_LOST")
  val outcomes = setOf(OUTCOME_ACCEPTED, OUTCOME_REJECTED, OUTCOME_AMBIGUOUS)
  val rejectReasons = setOf(
    "EXPIRED", "STALE_SESSION", "STALE_LEASE", "SCOPE_MISMATCH",
    "NOT_READY", "BUSY_ACTIVE_CALL", "INVALID_TRANSITION",
    "QUARANTINED", "M20_REJECTED", "INTERNAL_ERROR",
  )
  val deviceStates = setOf(
    "idle", "dialing", "ringing", "answered", "busy", "unanswered",
    "terminating", "ended", "cleanup_confirmed", "cleanup_unconfirmed",
    "failed", "ambiguous", "quarantined",
  )
  val reportAckReasons = setOf(
    "OK", "STALE_SESSION", "STALE_LEASE", "UNKNOWN_COMMAND",
    "SCOPE_MISMATCH", "INVALID_TRANSITION", "CONFLICT",
  )
  val callOverStates = setOf("cleanup_confirmed", "cleanup_unconfirmed", "quarantined")

  val lifecycleTransitions: Map<String, Set<String>> = mapOf(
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

  private val identifierPattern = Regex("^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")

  fun isValidIdentifier(value: String): Boolean = identifierPattern.matches(value)

  fun isAllowedTransition(fromState: String, toState: String): Boolean =
    lifecycleTransitions[fromState]?.contains(toState) == true

  fun mapControllerRejection(reason: M21RejectReason): String = when (reason) {
    M21RejectReason.NOT_READY -> "NOT_READY"
    M21RejectReason.BUSY -> "BUSY_ACTIVE_CALL"
    M21RejectReason.EXPIRED -> "EXPIRED"
    M21RejectReason.STALE -> "STALE_SESSION"
    M21RejectReason.INTERNAL -> "M20_REJECTED"
  }

  fun mapObservedState(state: M21ObservedCallState): String = when (state) {
    M21ObservedCallState.IDLE -> "idle"
    M21ObservedCallState.DIALING -> "dialing"
    M21ObservedCallState.RINGING -> "ringing"
    M21ObservedCallState.ANSWERED -> "answered"
    M21ObservedCallState.BUSY -> "busy"
    M21ObservedCallState.UNANSWERED -> "unanswered"
    M21ObservedCallState.TERMINATING -> "terminating"
    M21ObservedCallState.ENDED -> "ended"
    M21ObservedCallState.CLEANUP_CONFIRMED -> "cleanup_confirmed"
    M21ObservedCallState.CLEANUP_UNCONFIRMED -> "cleanup_unconfirmed"
  }

  fun mapEndCause(cause: M21EndCause): String = cause.name

  fun parseEndCause(wire: String): M21EndCause? = when (wire) {
    "REMOTE_STOP" -> M21EndCause.REMOTE_STOP
    "RUN_CANCELLED" -> M21EndCause.RUN_CANCELLED
    "LEASE_LOST" -> M21EndCause.LEASE_LOST
    else -> null
  }

  fun isCallReady(inputs: GatewayCallReadinessInputs): Boolean =
    inputs.shizukuReady && inputs.simReady && inputs.cellularService &&
      inputs.idleNoActiveCall && inputs.controllerIdle && !inputs.quarantined

  fun checkSessionGeneration(commandGeneration: Int, expected: Int?, durableMax: Int): GatewaySessionCheck =
    when {
      commandGeneration < durableMax -> GatewaySessionCheck.STALE
      expected == null -> GatewaySessionCheck.ESTABLISH
      commandGeneration == expected -> GatewaySessionCheck.CURRENT
      commandGeneration > expected -> GatewaySessionCheck.ADOPT_NEWER
      else -> GatewaySessionCheck.STALE
    }

  fun checkLease(commandLeaseId: String, commandLeaseGeneration: Int, stored: GatewayRunLease?): GatewayLeaseCheck {
    if (stored == null) return GatewayLeaseCheck.UNKNOWN_RUN
    if (commandLeaseGeneration < stored.leaseGeneration) return GatewayLeaseCheck.STALE
    if (commandLeaseGeneration > stored.leaseGeneration) return GatewayLeaseCheck.NEWER
    return if (commandLeaseId == stored.leaseId) GatewayLeaseCheck.CURRENT else GatewayLeaseCheck.STALE
  }

  fun parseCallCommand(fields: Map<String, Any?>): GatewayCallCommand? {
    val keys = fields.keys
    if (keys != dialCommandKeys && keys != endCommandKeys) return null
    if (fields["type"] != TYPE_COMMAND) return null
    if (asProtocolVersion(fields["protocolVersion"]) != PROTOCOL_VERSION) return null
    val kind = fields["command"] as? String ?: return null
    if (kind != KIND_DIAL && kind != KIND_END) return null
    if (kind == KIND_DIAL && keys != dialCommandKeys) return null
    if (kind == KIND_END && keys != endCommandKeys) return null
    val commandId = fields["commandId"] as? String ?: return null
    val runId = fields["runId"] as? String ?: return null
    val leaseId = fields["leaseId"] as? String ?: return null
    if (!isValidIdentifier(commandId) || !isValidIdentifier(runId) || !isValidIdentifier(leaseId)) return null
    val expiresAt = asPositiveLong(fields["expiresAt"]) ?: return null
    val sessionGeneration = asPositiveInt(fields["sessionGeneration"]) ?: return null
    val leaseGeneration = asPositiveInt(fields["leaseGeneration"]) ?: return null
    val endCause = fields["endCause"] as? String
    if (kind == KIND_END && (endCause == null || !endCauses.contains(endCause))) return null
    return GatewayCallCommand(kind, commandId, runId, expiresAt, sessionGeneration, leaseId, leaseGeneration, endCause)
  }

  fun parseReportReceipt(fields: Map<String, Any?>): GatewayCallReportReceipt? {
    val keys = fields.keys
    if (keys != reportAckKeys && keys != reportAckKeysWithReason) return null
    val kind = fields["type"] as? String ?: return null
    if (kind != TYPE_ACK_ACK && kind != TYPE_LIFECYCLE_ACK) return null
    if (asProtocolVersion(fields["protocolVersion"]) != PROTOCOL_VERSION) return null
    val commandId = fields["commandId"] as? String ?: return null
    if (!isValidIdentifier(commandId)) return null
    val recorded = fields["recorded"] as? Boolean ?: return null
    val reason = fields["reason"] as? String
    if (reason != null && !reportAckReasons.contains(reason)) return null
    if (keys == reportAckKeysWithReason && reason == null) return null
    return GatewayCallReportReceipt(kind, commandId, recorded, reason)
  }

  fun callReadinessFields(sequence: Long, inputs: GatewayCallReadinessInputs): Map<String, Any?> = linkedMapOf(
    "type" to TYPE_READINESS,
    "protocolVersion" to PROTOCOL_VERSION,
    "sequence" to sequence,
    "shizukuReady" to inputs.shizukuReady,
    "simReady" to inputs.simReady,
    "cellularService" to inputs.cellularService,
    "idleNoActiveCall" to inputs.idleNoActiveCall,
    "controllerIdle" to inputs.controllerIdle,
    "quarantined" to inputs.quarantined,
  )

  fun callAckFields(
    commandId: String,
    runId: String,
    leaseId: String,
    leaseGeneration: Int,
    sessionGeneration: Int,
    outcome: String,
    reasonCode: String?,
    observedState: String,
  ): Map<String, Any?> {
    require(outcomes.contains(outcome))
    require(deviceStates.contains(observedState))
    require((outcome == OUTCOME_REJECTED) == (reasonCode != null))
    if (reasonCode != null) require(rejectReasons.contains(reasonCode))
    return linkedMapOf<String, Any?>(
      "type" to TYPE_ACK,
      "protocolVersion" to PROTOCOL_VERSION,
      "commandId" to commandId,
      "runId" to runId,
      "leaseId" to leaseId,
      "leaseGeneration" to leaseGeneration,
      "sessionGeneration" to sessionGeneration,
      "outcome" to outcome,
    ).also { fields -> if (reasonCode != null) fields["reasonCode"] = reasonCode }.also { fields ->
      fields["observedState"] = observedState
    }
  }

  fun callLifecycleFields(
    commandId: String,
    runId: String,
    leaseId: String,
    leaseGeneration: Int,
    sessionGeneration: Int,
    fromState: String,
    toState: String,
    observedAtMs: Long,
  ): Map<String, Any?> {
    require(deviceStates.contains(fromState))
    require(deviceStates.contains(toState))
    require(isAllowedTransition(fromState, toState))
    require(observedAtMs >= 0)
    return linkedMapOf(
      "type" to TYPE_LIFECYCLE,
      "protocolVersion" to PROTOCOL_VERSION,
      "commandId" to commandId,
      "runId" to runId,
      "leaseId" to leaseId,
      "leaseGeneration" to leaseGeneration,
      "sessionGeneration" to sessionGeneration,
      "fromState" to fromState,
      "toState" to toState,
      "observedAt" to observedAtMs,
    )
  }

  fun isTerminalRejection(reason: String?): Boolean =
    reason == "OK" || reason == "UNKNOWN_COMMAND" || reason == "SCOPE_MISMATCH" ||
      reason == "INVALID_TRANSITION" || reason == "CONFLICT"

  private fun asProtocolVersion(value: Any?): Int? {
    val candidate = asPositiveInt(value) ?: return null
    return candidate.takeIf { it == PROTOCOL_VERSION }
  }

  private fun asPositiveInt(value: Any?): Int? = when (value) {
    is Int -> value.takeIf { it > 0 }
    is Long -> value.takeIf { it in 1..Int.MAX_VALUE }?.toInt()
    else -> null
  }

  private fun asPositiveLong(value: Any?): Long? = when (value) {
    is Int -> value.takeIf { it > 0 }?.toLong()
    is Long -> value.takeIf { it > 0 }
    else -> null
  }
}
