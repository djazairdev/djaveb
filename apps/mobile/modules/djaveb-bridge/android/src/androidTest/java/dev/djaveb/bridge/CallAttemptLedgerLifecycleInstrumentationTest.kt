package dev.djaveb.bridge

import android.content.Context
import android.test.InstrumentationTestCase
import java.util.UUID

/**
 * Lifecycle coverage for the issue #21 ledger-leak fix. The production-path tests below execute the
 * real CallControlReadiness.inspect and CallAttemptWatchdog.attach entry points (highest-frequency
 * leak sites, including the dispatch-preflight shape) and place no calls. Release evidence for those
 * paths comes from these runs plus the connected-test logcat gate (zero SQLite leak warnings).
 * CallControlState.stopOwnedAttempt and CallAttemptDispatcher ledger paths stay inspection-only: the
 * former needs a bound InCallService and the latter would place a real call.
 */
class CallAttemptLedgerLifecycleInstrumentationTest : InstrumentationTestCase() {
  private lateinit var testContext: Context

  override fun setUp() {
    super.setUp()
    testContext = getInstrumentation().targetContext
    testContext.deleteDatabase(TEST_DATABASE_NAME)
    testContext.deleteDatabase(CallAttemptLedger.DATABASE_NAME)
  }

  override fun tearDown() {
    testContext.deleteDatabase(TEST_DATABASE_NAME)
    testContext.deleteDatabase(CallAttemptLedger.DATABASE_NAME)
    super.tearDown()
  }

  fun testRepeatedReadinessInspectReleasesProductionHelper() {
    val first = CallControlReadiness.inspect(testContext)
    assertEquals("unused", first.attemptState)
    repeat(24) {
      val next = CallControlReadiness.inspect(testContext)
      assertEquals(first.blockingReason, next.blockingReason)
      assertEquals(first.attemptState, next.attemptState)
      assertEquals(first.canStartApprovedAttempt, next.canStartApprovedAttempt)
    }
  }

  fun testRepeatedWatchdogAttachReusesProcessHelper() {
    repeat(25) {
      CallAttemptWatchdog.attach(testContext)
      assertFalse(CallAttemptWatchdog.isOwnershipAmbiguous())
      assertFalse(CallAttemptWatchdog.isAttemptQuarantined())
    }
  }

  fun testRepeatedShortLivedAccessReleasesHelper() {
    repeat(25) {
      newLedger().use { ledger ->
        ledger.quarantineInterruptedAttempt()
        assertNull(ledger.read())
        assertTrue(ledger.prepareAttempt("not-a-uuid", true, true) is CallAttemptPreparation.Rejected)
      }
    }
    newLedger().use { reopened ->
      assertNull(reopened.read())
      val created = reopened.prepareAttempt(UUID.randomUUID().toString(), true, true) as CallAttemptPreparation.Created
      assertEquals(CallAttemptLedger.PREPARED, created.attempt.state)
      assertTrue(reopened.markDispatchStarted(created.attempt.attemptId))
    }
    newLedger().use { reopened ->
      val dispatching = requireNotNull(reopened.read())
      assertEquals(CallAttemptLedger.DISPATCHING, dispatching.state)
    }
  }

  fun testExceptionDuringUseReleasesHelperAndPreservesHistory() {
    val authorizationId = UUID.randomUUID().toString()
    newLedger().use { ledger ->
      val created = ledger.prepareAttempt(authorizationId, true, true) as CallAttemptPreparation.Created
      assertTrue(ledger.markDispatchStarted(created.attempt.attemptId))
    }
    val helper = newLedger()
    val failure = runCatching {
      helper.use {
        throw IllegalStateException("simulated dispatcher failure")
      }
    }
    assertTrue(failure.exceptionOrNull() is IllegalStateException)
    helper.use { reopened ->
      val attempt = requireNotNull(reopened.read())
      assertEquals(CallAttemptLedger.DISPATCHING, attempt.state)
      assertTrue(reopened.markConnected(attempt.attemptId))
      assertEquals(3, reopened.events(attempt.attemptId).size)
    }
  }

  fun testEarlyReturnInsideUseStillClosesHelper() {
    val created = newLedger().use { ledger ->
      ledger.prepareAttempt(UUID.randomUUID().toString(), true, true) as CallAttemptPreparation.Created
    }
    val helper = newLedger()
    val outcome = helper.use { ledger ->
      val attempt = ledger.read() ?: return@use "empty"
      if (attempt.attemptId != created.attempt.attemptId) return@use "mismatch"
      if (!ledger.markDispatchStarted(attempt.attemptId)) return@use "conflict"
      "dispatched"
    }
    assertEquals("dispatched", outcome)
    helper.use { reopened ->
      val attempt = requireNotNull(reopened.read())
      assertEquals(created.attempt.attemptId, attempt.attemptId)
      assertEquals(CallAttemptLedger.DISPATCHING, attempt.state)
    }
  }

  private fun newLedger(processEpoch: String = "lifecycle-test") = CallAttemptLedger(testContext, TEST_DATABASE_NAME, processEpoch)

  companion object {
    private const val TEST_DATABASE_NAME = "call_attempt_lifecycle_test.db"
  }
}
