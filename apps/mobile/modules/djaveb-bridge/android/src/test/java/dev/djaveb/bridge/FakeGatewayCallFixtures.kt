package dev.djaveb.bridge

internal class FakeGatewayCallStore : GatewayCallStore {
  private data class Row(
    var record: GatewayCallRecord,
    var ackAcked: Boolean = false,
    val order: Long,
  )

  private data class QueuedLifecycle(
    val id: Long,
    val commandId: String,
    val fromState: String,
    val toState: String,
    val observedAtMs: Long,
    var acked: Boolean = false,
  )

  private val rows = linkedMapOf<String, Row>()
  private val lifecycleQueue = mutableListOf<QueuedLifecycle>()
  private val runLeases = mutableMapOf<String, GatewayRunLease>()
  private var maxSessionGeneration = 0
  private var quarantined = false
  private var nextOrder = 0L
  private var nextLifecycleId = 1L

  override fun claim(command: GatewayCallCommand, nowMs: Long): GatewayCallClaimResult {
    val existing = rows[command.commandId]
    if (existing != null) return GatewayCallClaimResult.Duplicate(existing.record)
    val record = GatewayCallRecord(
      commandId = command.commandId,
      runId = command.runId,
      kind = command.kind,
      leaseId = command.leaseId,
      leaseGeneration = command.leaseGeneration,
      sessionGeneration = command.sessionGeneration,
      expiresAtMs = command.expiresAtMs,
      outcome = null,
      reasonCode = null,
      observedState = null,
      lastFromState = null,
      lastToState = null,
      observedAtMs = null,
    )
    rows[command.commandId] = Row(record, order = nextOrder++)
    return GatewayCallClaimResult.Claimed
  }

  override fun recordOutcome(commandId: String, outcome: String, reasonCode: String?, observedState: String): Boolean {
    val row = rows[commandId] ?: return false
    if (row.record.outcome != null) return false
    row.record = row.record.copy(outcome = outcome, reasonCode = reasonCode, observedState = observedState)
    row.ackAcked = false
    return true
  }

  override fun requeueAck(commandId: String) {
    val row = rows[commandId] ?: return
    if (row.record.outcome != null) row.ackAcked = false
  }

  override fun recordLifecycle(commandId: String, fromState: String, toState: String, observedAtMs: Long): Boolean {
    val row = rows[commandId] ?: return false
    row.record = row.record.copy(lastFromState = fromState, lastToState = toState, observedAtMs = observedAtMs)
    lifecycleQueue.add(QueuedLifecycle(nextLifecycleId++, commandId, fromState, toState, observedAtMs))
    return true
  }

  override fun clearLifecycleChain(commandId: String) {
    val row = rows[commandId] ?: return
    row.record = row.record.copy(lastFromState = null, lastToState = null, observedAtMs = null)
    lifecycleQueue.removeIf { it.commandId == commandId }
  }

  override fun pendingAcks(): List<GatewayCallAck> = rows.values
    .filter { it.record.outcome != null && !it.ackAcked }
    .sortedBy { it.order }
    .map {
      GatewayCallAck(
        commandId = it.record.commandId,
        runId = it.record.runId,
        leaseId = it.record.leaseId,
        leaseGeneration = it.record.leaseGeneration,
        sessionGeneration = it.record.sessionGeneration,
        outcome = requireNotNull(it.record.outcome),
        reasonCode = it.record.reasonCode,
        observedState = requireNotNull(it.record.observedState),
      )
    }

  override fun pendingLifecycles(): List<GatewayCallLifecycleReport> = lifecycleQueue
    .filter { !it.acked }
    .sortedBy { it.id }
    .mapNotNull { queued ->
      val record = rows[queued.commandId]?.record ?: return@mapNotNull null
      GatewayCallLifecycleReport(
        commandId = queued.commandId,
        runId = record.runId,
        leaseId = record.leaseId,
        leaseGeneration = record.leaseGeneration,
        sessionGeneration = record.sessionGeneration,
        fromState = queued.fromState,
        toState = queued.toState,
        observedAtMs = queued.observedAtMs,
      )
    }

  override fun acknowledgeAck(commandId: String) {
    val row = rows[commandId] ?: return
    if (row.record.outcome != null) row.ackAcked = true
  }

  override fun acknowledgeLifecycle(commandId: String) {
    lifecycleQueue.filter { it.commandId == commandId && !it.acked }.minByOrNull { it.id }?.acked = true
  }

  override fun runLease(runId: String): GatewayRunLease? = runLeases[runId]

  override fun storeRunLease(runId: String, leaseId: String, leaseGeneration: Int) {
    runLeases[runId] = GatewayRunLease(leaseId, leaseGeneration)
  }

  override fun maxSessionGeneration(): Int = maxSessionGeneration

  override fun updateMaxSessionGeneration(generation: Int) {
    if (generation > maxSessionGeneration) maxSessionGeneration = generation
  }

  override fun isQuarantined(): Boolean = quarantined

  override fun setQuarantined(quarantined: Boolean) {
    this.quarantined = quarantined
  }

  override fun acceptedDialForRun(runId: String): GatewayCallRecord? = rows.values
    .sortedBy { it.order }
    .map { it.record }
    .firstOrNull { it.runId == runId && it.kind == GatewayCallPolicy.KIND_DIAL && it.outcome == GatewayCallPolicy.OUTCOME_ACCEPTED }

  override fun find(commandId: String): GatewayCallRecord? = rows[commandId]?.record

  override fun hasInflightDial(): Boolean = rows.values.any { isInflight(it.record) }

  override fun recoverUnfinished(): GatewayCallRecovery {
    val ambiguousIds = mutableListOf<String>()
    for (row in rows.values) {
      if (row.record.outcome == null) {
        row.record = row.record.copy(outcome = GatewayCallPolicy.OUTCOME_AMBIGUOUS, reasonCode = null, observedState = "ambiguous")
        row.ackAcked = false
        ambiguousIds.add(row.record.commandId)
        clearLifecycleChain(row.record.commandId)
      }
    }
    var uncertainCall = false
    for (row in rows.values) {
      if (isInflight(row.record)) {
        clearLifecycleChain(row.record.commandId)
        uncertainCall = true
      }
    }
    val quarantine = ambiguousIds.isNotEmpty() || uncertainCall
    if (quarantine) setQuarantined(true)
    return GatewayCallRecovery(ambiguousIds, quarantine)
  }

  override fun close() {
  }

  private fun isInflight(record: GatewayCallRecord): Boolean =
    record.kind == GatewayCallPolicy.KIND_DIAL &&
      record.outcome == GatewayCallPolicy.OUTCOME_ACCEPTED &&
      (record.lastToState == null || !GatewayCallPolicy.callOverStates.contains(record.lastToState))
}

internal class FakeM20CallController(
  var dialResult: M21ControllerResult = M21ControllerResult.Accepted,
  var endResult: M21ControllerResult = M21ControllerResult.Accepted,
  var stopResult: M21ControllerResult = M21ControllerResult.Accepted,
  var dialThrows: Boolean = false,
  var observedState: M21ObservedCallState = M21ObservedCallState.IDLE,
  var stateThrows: Boolean = false,
) : M20CallController {
  val dialCalls = mutableListOf<M21DialCommand>()
  val endCalls = mutableListOf<M21EndCommand>()
  val stopCalls = mutableListOf<M21LocalStopReason>()

  override fun handleDial(command: M21DialCommand): M21ControllerResult {
    dialCalls.add(command)
    if (dialThrows) throw RuntimeException("Fake M20 dial failure.")
    return dialResult
  }

  override fun handleEnd(command: M21EndCommand): M21ControllerResult {
    endCalls.add(command)
    return endResult
  }

  override fun requestLocalStop(reason: M21LocalStopReason): M21ControllerResult {
    stopCalls.add(reason)
    return stopResult
  }

  override val currentObservedState: M21ObservedCallState
    get() {
      if (stateThrows) throw RuntimeException("Fake M20 state failure.")
      return observedState
    }
}
