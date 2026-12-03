package dev.djaveb.bridge

import android.content.Context
import android.test.InstrumentationTestCase

class GatewayJobLedgerInstrumentationTest : InstrumentationTestCase() {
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

  fun testClaimIsUniqueAfterClosingAndReopeningLedger() {
    val jobId = "ledger_claim_reopen"
    val ledger = newLedger()
    try {
      assertEquals(GatewayClaimResult.Claimed, ledger.claim(jobId, 1_000L))
    } finally {
      ledger.close()
    }

    val reopened = newLedger()
    try {
      val duplicate = reopened.claim(jobId, 2_000L)
      assertTrue(duplicate is GatewayClaimResult.Duplicate)
      assertEquals("claimed", (duplicate as GatewayClaimResult.Duplicate).state)
      assertNull(duplicate.result)
    } finally {
      reopened.close()
    }
  }

  fun testCallbackReceiptSurvivesLedgerReopen() {
    val jobId = "ledger_callback_reopen"
    val ledger = newLedger()
    try {
      assertEquals(GatewayClaimResult.Claimed, ledger.claim(jobId, System.currentTimeMillis()))
      assertTrue(ledger.markSubmitted(jobId))
      assertTrue(ledger.recordCallback(jobId, "sent"))
    } finally {
      ledger.close()
    }

    val reopened = newLedger()
    try {
      assertEquals(listOf(GatewayReceipt(jobId, "sent")), reopened.pendingReceipts())
    } finally {
      reopened.close()
    }
  }

  fun testUnsubmittedClaimRecoversAsFailedWithoutASecondClaim() {
    val jobId = "ledger_claim_recovery"
    val claimedAt = System.currentTimeMillis()
    val ledger = newLedger()
    try {
      assertEquals(GatewayClaimResult.Claimed, ledger.claim(jobId, claimedAt))
    } finally {
      ledger.close()
    }

    val reopened = newLedger()
    try {
      assertEquals(listOf(GatewayReceipt(jobId, "failed")), reopened.recoverUnfinished(claimedAt + 1))
      val duplicate = reopened.claim(jobId, claimedAt + 2)
      assertTrue(duplicate is GatewayClaimResult.Duplicate)
      assertEquals("failed", (duplicate as GatewayClaimResult.Duplicate).state)
      assertEquals("failed", duplicate.result)
    } finally {
      reopened.close()
    }
  }

  fun testSubmittedJobRecoversAsAmbiguousWithoutASecondClaim() {
    val jobId = "ledger_ambiguous_reopen"
    val ledger = newLedger()
    val recoveryAt = try {
      assertEquals(GatewayClaimResult.Claimed, ledger.claim(jobId, System.currentTimeMillis()))
      assertTrue(ledger.markSubmitted(jobId))
      System.currentTimeMillis() + CALLBACK_WAIT_MS
    } finally {
      ledger.close()
    }

    val reopened = newLedger()
    try {
      assertEquals(
        listOf(GatewayReceipt(jobId, "ambiguous")),
        reopened.recoverUnfinished(recoveryAt),
      )
      val duplicate = reopened.claim(jobId, recoveryAt + 1)
      assertTrue(duplicate is GatewayClaimResult.Duplicate)
      assertEquals("ambiguous", (duplicate as GatewayClaimResult.Duplicate).state)
      assertEquals("ambiguous", duplicate.result)
    } finally {
      reopened.close()
    }
  }

  fun testLateCallbackResolvesAmbiguousReceiptAfterItWasAcknowledged() {
    val jobId = "ledger_late_callback"
    val recoveryAt = System.currentTimeMillis() + CALLBACK_WAIT_MS
    val ledger = newLedger()
    try {
      assertEquals(GatewayClaimResult.Claimed, ledger.claim(jobId, recoveryAt - CALLBACK_WAIT_MS))
      assertTrue(ledger.markSubmitted(jobId))
      assertEquals(listOf(GatewayReceipt(jobId, "ambiguous")), ledger.recoverUnfinished(recoveryAt))
      ledger.acknowledge(jobId)

      assertTrue(ledger.recordCallback(jobId, "sent"))
      assertEquals(listOf(GatewayReceipt(jobId, "sent")), ledger.pendingReceipts())
      assertFalse(ledger.recordCallback(jobId, "failed"))
    } finally {
      ledger.close()
    }
  }

  private fun newLedger(): GatewayJobLedger = GatewayJobLedger(testContext, TEST_DATABASE_NAME)

  private companion object {
    const val TEST_DATABASE_NAME = "managed_gateway_jobs_instrumentation_test.db"
    const val CALLBACK_WAIT_MS = 120_000L
  }
}
