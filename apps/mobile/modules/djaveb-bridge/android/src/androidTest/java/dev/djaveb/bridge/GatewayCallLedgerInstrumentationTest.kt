package dev.djaveb.bridge

import android.content.Context
import android.test.InstrumentationTestCase

class GatewayCallLedgerInstrumentationTest : InstrumentationTestCase() {
  private lateinit var testContext: Context

  override fun setUp() {
    super.setUp()
    testContext = getInstrumentation().targetContext
    testContext.deleteDatabase(TEST_DATABASE_NAME)
  }

  override fun tearDown() {
    testContext.deleteDatabase(TEST_DATABASE_NAME)
    super.tearDown()
  }

  fun testClaimSurvivesReopenAsDuplicate() {
    val ledger = newLedger()
    try {
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_reopen"), 1_000L))
    } finally {
      ledger.close()
    }

    val reopened = newLedger()
    try {
      val duplicate = reopened.claim(dialCommand("cmd_reopen"), 2_000L)
      assertTrue(duplicate is GatewayCallClaimResult.Duplicate)
      assertEquals("run_01", (duplicate as GatewayCallClaimResult.Duplicate).record.runId)
      assertNull(duplicate.record.outcome)
    } finally {
      reopened.close()
    }
  }

  fun testFirstOutcomeWinsAndAckRequeues() {
    val ledger = newLedger()
    try {
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_outcome"), 1_000L))
      assertTrue(ledger.recordOutcome("cmd_outcome", "accepted", null, "idle"))
      assertFalse(ledger.recordOutcome("cmd_outcome", "ambiguous", null, "ambiguous"))
      assertFalse(ledger.recordOutcome("cmd_missing", "accepted", null, "idle"))
      assertEquals(1, ledger.pendingAcks().size)
      assertEquals("accepted", ledger.pendingAcks()[0].outcome)
      ledger.acknowledgeAck("cmd_outcome")
      assertTrue(ledger.pendingAcks().isEmpty())
      ledger.requeueAck("cmd_outcome")
      assertEquals(1, ledger.pendingAcks().size)
      ledger.requeueAck("cmd_missing")
      assertEquals(1, ledger.pendingAcks().size)
    } finally {
      ledger.close()
    }
  }

  fun testLifecycleQueueDeliversInOrderAndAcksOldestFirst() {
    val ledger = newLedger()
    try {
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_life"), 1_000L))
      assertFalse(ledger.recordLifecycle("cmd_missing", "idle", "dialing", 1_000L))
      assertTrue(ledger.recordOutcome("cmd_life", "accepted", null, "idle"))
      assertTrue(ledger.recordLifecycle("cmd_life", "idle", "dialing", 1_000L))
      assertTrue(ledger.recordLifecycle("cmd_life", "dialing", "ringing", 2_000L))
      val pending = ledger.pendingLifecycles()
      assertEquals(2, pending.size)
      assertEquals("idle", pending[0].fromState)
      assertEquals("dialing", pending[0].toState)
      assertEquals(1_000L, pending[0].observedAtMs)
      assertEquals("dialing", pending[1].fromState)
      assertEquals("ringing", pending[1].toState)
      assertEquals("run_01", pending[1].runId)
      assertEquals("lease_01", pending[1].leaseId)
      ledger.acknowledgeLifecycle("cmd_life")
      val remaining = ledger.pendingLifecycles()
      assertEquals(1, remaining.size)
      assertEquals("ringing", remaining[0].toState)
      ledger.acknowledgeLifecycle("cmd_life")
      assertTrue(ledger.pendingLifecycles().isEmpty())
      ledger.acknowledgeLifecycle("cmd_life")
      ledger.acknowledgeLifecycle("cmd_missing")
      assertEquals("ringing", requireNotNull(ledger.find("cmd_life")).lastToState)
    } finally {
      ledger.close()
    }
  }

  fun testRunLeaseAndSessionGenerationPersistAcrossReopen() {
    val ledger = newLedger()
    try {
      assertEquals(0, ledger.maxSessionGeneration())
      assertNull(ledger.runLease("run_01"))
      ledger.storeRunLease("run_01", "lease_01", 7)
      ledger.updateMaxSessionGeneration(5)
      ledger.updateMaxSessionGeneration(3)
      assertEquals(5, ledger.maxSessionGeneration())
      ledger.storeRunLease("run_01", "lease_02", 8)
    } finally {
      ledger.close()
    }

    val reopened = newLedger()
    try {
      assertEquals(GatewayRunLease("lease_02", 8), reopened.runLease("run_01"))
      assertEquals(5, reopened.maxSessionGeneration())
    } finally {
      reopened.close()
    }
  }

  fun testQuarantinePersistsAcrossReopen() {
    val ledger = newLedger()
    try {
      assertFalse(ledger.isQuarantined())
      ledger.setQuarantined(true)
    } finally {
      ledger.close()
    }

    val quarantined = newLedger()
    try {
      assertTrue(quarantined.isQuarantined())
      quarantined.setQuarantined(false)
    } finally {
      quarantined.close()
    }

    val cleared = newLedger()
    try {
      assertFalse(cleared.isQuarantined())
    } finally {
      cleared.close()
    }
  }

  fun testRecoveryMarksStrandedClaimAmbiguousAndQuarantines() {
    val ledger = newLedger()
    try {
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_stranded"), 1_000L))
      assertTrue(ledger.pendingAcks().isEmpty())
    } finally {
      ledger.close()
    }

    val reopened = newLedger()
    try {
      val recovery = reopened.recoverUnfinished()
      assertEquals(listOf("cmd_stranded"), recovery.ambiguousCommandIds)
      assertTrue(recovery.quarantineSet)
      assertTrue(reopened.isQuarantined())
      val record = requireNotNull(reopened.find("cmd_stranded"))
      assertEquals("ambiguous", record.outcome)
      assertEquals("ambiguous", record.observedState)
      assertNull(record.reasonCode)
      val pending = reopened.pendingAcks()
      assertEquals(1, pending.size)
      assertEquals("cmd_stranded", pending[0].commandId)
      assertEquals("ambiguous", pending[0].outcome)
    } finally {
      reopened.close()
    }
  }

  fun testRecoveryClearsInflightChainButKeepsTerminalAndRejected() {
    val ledger = newLedger()
    try {
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_inflight", "run_inflight"), 1_000L))
      assertTrue(ledger.recordOutcome("cmd_inflight", "accepted", null, "idle"))
      assertTrue(ledger.recordLifecycle("cmd_inflight", "idle", "dialing", 1_000L))
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_terminal", "run_terminal"), 1_000L))
      assertTrue(ledger.recordOutcome("cmd_terminal", "accepted", null, "idle"))
      assertTrue(ledger.recordLifecycle("cmd_terminal", "idle", "dialing", 1_000L))
      assertTrue(ledger.recordLifecycle("cmd_terminal", "dialing", "failed", 2_000L))
      assertTrue(ledger.recordLifecycle("cmd_terminal", "failed", "cleanup_confirmed", 3_000L))
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_rejected", "run_rejected"), 1_000L))
      assertTrue(ledger.recordOutcome("cmd_rejected", "rejected_before_action", "NOT_READY", "idle"))
    } finally {
      ledger.close()
    }

    val reopened = newLedger()
    try {
      val recovery = reopened.recoverUnfinished()
      assertTrue(recovery.ambiguousCommandIds.isEmpty())
      assertTrue(recovery.quarantineSet)
      assertTrue(reopened.isQuarantined())
      assertEquals("accepted", requireNotNull(reopened.find("cmd_inflight")).outcome)
      assertNull(requireNotNull(reopened.find("cmd_inflight")).lastToState)
      assertEquals("cleanup_confirmed", requireNotNull(reopened.find("cmd_terminal")).lastToState)
      assertEquals("rejected_before_action", requireNotNull(reopened.find("cmd_rejected")).outcome)
      val queued = reopened.pendingLifecycles().map { it.commandId to it.toState }
      assertFalse(queued.any { it.first == "cmd_inflight" })
      assertTrue(queued.contains("cmd_terminal" to "cleanup_confirmed"))
    } finally {
      reopened.close()
    }
  }

  fun testRecoveryWithoutUncertaintyLeavesQuarantineClear() {
    val ledger = newLedger()
    try {
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_done"), 1_000L))
      assertTrue(ledger.recordOutcome("cmd_done", "accepted", null, "idle"))
      assertTrue(ledger.recordLifecycle("cmd_done", "idle", "dialing", 1_000L))
      assertTrue(ledger.recordLifecycle("cmd_done", "dialing", "failed", 2_000L))
      assertTrue(ledger.recordLifecycle("cmd_done", "failed", "cleanup_confirmed", 3_000L))
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_no", "run_no"), 1_000L))
      assertTrue(ledger.recordOutcome("cmd_no", "rejected_before_action", "BUSY_ACTIVE_CALL", "idle"))
    } finally {
      ledger.close()
    }

    val reopened = newLedger()
    try {
      val recovery = reopened.recoverUnfinished()
      assertTrue(recovery.ambiguousCommandIds.isEmpty())
      assertFalse(recovery.quarantineSet)
      assertFalse(reopened.isQuarantined())
      assertFalse(reopened.hasInflightDial())
    } finally {
      reopened.close()
    }
  }

  fun testAcceptedDialLookupAndInflight() {
    val ledger = newLedger()
    try {
      assertFalse(ledger.hasInflightDial())
      assertNull(ledger.acceptedDialForRun("run_01"))
      assertNull(ledger.find("cmd_missing"))
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(dialCommand("cmd_dial"), 1_000L))
      assertTrue(ledger.recordOutcome("cmd_dial", "accepted", null, "idle"))
      assertEquals("cmd_dial", requireNotNull(ledger.acceptedDialForRun("run_01")).commandId)
      assertTrue(ledger.hasInflightDial())
      assertTrue(ledger.recordLifecycle("cmd_dial", "idle", "dialing", 1_000L))
      assertTrue(ledger.hasInflightDial())
      assertTrue(ledger.recordLifecycle("cmd_dial", "dialing", "failed", 2_000L))
      assertTrue(ledger.recordLifecycle("cmd_dial", "failed", "cleanup_unconfirmed", 3_000L))
      assertFalse(ledger.hasInflightDial())
      assertEquals(GatewayCallClaimResult.Claimed, ledger.claim(endCommand("cmd_end"), 4_000L))
      assertTrue(ledger.recordOutcome("cmd_end", "accepted", null, "terminating"))
      assertEquals("cmd_dial", requireNotNull(ledger.acceptedDialForRun("run_01")).commandId)
    } finally {
      ledger.close()
    }
  }

  private fun newLedger(): GatewayCallLedger = GatewayCallLedger(testContext, TEST_DATABASE_NAME)

  private fun dialCommand(commandId: String, runId: String = "run_01"): GatewayCallCommand = GatewayCallCommand(
    kind = "dial",
    commandId = commandId,
    runId = runId,
    expiresAtMs = 9_000_000_000_000L,
    sessionGeneration = 3,
    leaseId = "lease_01",
    leaseGeneration = 7,
    endCause = null,
  )

  private fun endCommand(commandId: String): GatewayCallCommand = GatewayCallCommand(
    kind = "end",
    commandId = commandId,
    runId = "run_01",
    expiresAtMs = 9_000_000_000_000L,
    sessionGeneration = 3,
    leaseId = "lease_01",
    leaseGeneration = 7,
    endCause = "REMOTE_STOP",
  )

  private companion object {
    const val TEST_DATABASE_NAME = "managed_gateway_calls_instrumentation_test.db"
  }
}
