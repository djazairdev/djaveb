package dev.djaveb.bridge

import android.content.Context
import android.content.ContentValues
import android.provider.Settings
import android.test.InstrumentationTestCase
import android.os.SystemClock
import java.util.UUID

class CallAttemptLedgerInstrumentationTest : InstrumentationTestCase() {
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

  fun testAttemptPersistsBeforeDispatchAndCannotBeClaimedTwice() {
    val authorizationId = UUID.randomUUID().toString()
    val created = newLedger().use { ledger -> ledger.prepareAttempt(authorizationId, true, true) }
    assertTrue(created is CallAttemptPreparation.Created)
    val attempt = (created as CallAttemptPreparation.Created).attempt
    assertTrue(attempt.attemptId.matches(ATTEMPT_ID_PATTERN))
    assertEquals(CallAttemptLedger.PREPARED, attempt.state)
    assertTrue(attempt.preparedElapsedMs > 0L)
      val actualBootCount = Settings.Global.getInt(testContext.contentResolver, Settings.Global.BOOT_COUNT, -1)
      assertTrue(actualBootCount >= 0)
      assertEquals(actualBootCount, attempt.bootCount)
    assertNull(attempt.dispatchStartedElapsedMs)

    newLedger().use { reopened ->
      assertEquals(attempt, reopened.read())
      val duplicate = reopened.prepareAttempt(UUID.randomUUID().toString(), true, true)
      assertTrue(duplicate is CallAttemptPreparation.Existing)
      assertEquals(attempt, (duplicate as CallAttemptPreparation.Existing).attempt)
      assertTrue(reopened.prepareAttempt(authorizationId, true, true) !is CallAttemptPreparation.Created)
      assertFalse(reopened.markConnected(attempt.attemptId))
      assertTrue(reopened.markDispatchStarted(attempt.attemptId))
      assertFalse(reopened.markDispatchStarted(attempt.attemptId))
    }

    newLedger().use { reopened ->
      val dispatching = requireNotNull(reopened.read())
      assertEquals(CallAttemptLedger.DISPATCHING, dispatching.state)
      assertTrue(requireNotNull(dispatching.dispatchStartedElapsedMs) >= dispatching.preparedElapsedMs)
      assertTrue(reopened.markConnected(attempt.attemptId))
      assertFalse(reopened.prepareAttempt(UUID.randomUUID().toString(), true, true) is CallAttemptPreparation.Created)
      assertTrue(reopened.markTerminating(attempt.attemptId))
      assertTrue(reopened.markEnded(attempt.attemptId))
      assertFalse(reopened.markDispatchStarted(attempt.attemptId))
    }
  }

  fun testProcessRestartQuarantinesAndRequiresObservedCleanup() {
    val attempt = newLedger(processEpoch = "process-before-restart").use { ledger ->
      val created = ledger.prepareAttempt(UUID.randomUUID().toString(), true, true) as CallAttemptPreparation.Created
      assertTrue(ledger.markDispatchStarted(created.attempt.attemptId))
      requireNotNull(ledger.read())
    }
    val restarted = newLedger(processEpoch = "process-after-restart")
    try {
      val quarantined = requireNotNull(restarted.quarantineInterruptedAttempt())
      assertEquals(CallAttemptLedger.QUARANTINED, quarantined.state)
      assertNull(quarantined.finishedElapsedMs)
      assertEquals(CallAttemptLedger.QUARANTINED, requireNotNull(restarted.read()).state)
      assertTrue(restarted.markEnded(attempt.attemptId))
      assertEquals(CallAttemptLedger.ENDED_CONFIRMED, requireNotNull(restarted.read()).state)
    } finally {
      restarted.close()
    }
  }

  fun testMigrationPreservesHistoricalAttemptAndArchiveAndBlocksQuarantine() {
    testContext.deleteDatabase(TEST_DATABASE_NAME)
    val priorId = UUID.randomUUID().toString()
    val oldDb = testContext.openOrCreateDatabase(TEST_DATABASE_NAME, Context.MODE_PRIVATE, null)
    oldDb.execSQL("CREATE TABLE call_attempt (_id INTEGER PRIMARY KEY CHECK(_id=1), attempt_id TEXT NOT NULL, state TEXT NOT NULL, prepared_elapsed_ms INTEGER NOT NULL, dispatch_started_elapsed_ms INTEGER, connected_elapsed_ms INTEGER, finished_elapsed_ms INTEGER, boot_count INTEGER NOT NULL, process_epoch TEXT NOT NULL)")
    oldDb.insertOrThrow("call_attempt", null, ContentValues().apply {
      put("_id", 1); put("attempt_id", priorId); put("state", CallAttemptLedger.QUARANTINED)
      put("prepared_elapsed_ms", 10L); put("dispatch_started_elapsed_ms", 20L); put("boot_count", 3); put("process_epoch", "legacy-process")
    })
    oldDb.version = 1
    oldDb.close()

    newLedger().use { migrated ->
      val attempt = requireNotNull(migrated.read())
      assertEquals(priorId, attempt.attemptId)
      assertEquals(CallAttemptLedger.QUARANTINED, attempt.state)
      assertEquals(20L, attempt.dispatchStartedElapsedMs)
      val duplicate = migrated.prepareAttempt(UUID.randomUUID().toString(), true, true)
      assertTrue(duplicate is CallAttemptPreparation.Existing)
      val archivedCount = migrated.readableDatabase.rawQuery("SELECT COUNT(*) FROM call_attempt_v1_archive", null).use { cursor -> cursor.moveToFirst(); cursor.getInt(0) }
      assertEquals(1, archivedCount)
    }
  }

  fun testMigrationWithMissingLegacyColumnRollsBackWithoutRenamingData() {
    testContext.deleteDatabase(TEST_DATABASE_NAME)
    val oldDb = testContext.openOrCreateDatabase(TEST_DATABASE_NAME, Context.MODE_PRIVATE, null)
    oldDb.execSQL("CREATE TABLE call_attempt (_id INTEGER PRIMARY KEY CHECK(_id=1), attempt_id TEXT NOT NULL, state TEXT NOT NULL, prepared_elapsed_ms INTEGER NOT NULL, dispatch_started_elapsed_ms INTEGER, connected_elapsed_ms INTEGER, finished_elapsed_ms INTEGER, boot_count INTEGER NOT NULL)")
    oldDb.insertOrThrow("call_attempt", null, ContentValues().apply {
      put("_id", 1); put("attempt_id", "legacy-attempt"); put("state", CallAttemptLedger.ENDED_CONFIRMED)
      put("prepared_elapsed_ms", 10L); put("dispatch_started_elapsed_ms", 20L); put("boot_count", 3)
    })
    oldDb.version = 1
    oldDb.close()

    val ledger = newLedger()
    try {
      val migration = runCatching { ledger.read() }
      assertTrue(migration.isFailure)
      assertTrue(requireNotNull(migration.exceptionOrNull()).message.orEmpty().contains("process_epoch"))
    } finally {
      ledger.close()
    }
    val db = testContext.openOrCreateDatabase(TEST_DATABASE_NAME, Context.MODE_PRIVATE, null)
    try {
      val tableNames = db.rawQuery("SELECT name FROM sqlite_master WHERE type = 'table'", null).use { cursor ->
        buildSet { while (cursor.moveToNext()) add(cursor.getString(0)) }
      }
      assertTrue(tableNames.contains("call_attempt"))
      assertFalse(tableNames.contains("call_attempt_v1_archive"))
      assertFalse(tableNames.contains("attempts"))
      assertEquals(1, db.version)
      val priorRow = db.rawQuery("SELECT attempt_id FROM call_attempt WHERE _id = 1", null).use { cursor -> cursor.moveToFirst(); cursor.getString(0) }
      assertEquals("legacy-attempt", priorRow)
    } finally {
      db.close()
    }
  }

  fun testWatchdogRequestsAreAppendOnlyTimedAndDistinguishUserStop() {
    val ledger = newLedger()
    try {
      val attempt = ledger.prepareAttempt(UUID.randomUUID().toString(), true, true) as CallAttemptPreparation.Created
      assertTrue(ledger.markDispatchStarted(attempt.attempt.attemptId))
      val now = SystemClock.elapsedRealtime()
      assertTrue(ledger.recordDisconnectRequested(attempt.attempt.attemptId, now, CallAttemptLedger.REASON_RING_DEADLINE))
      assertTrue(ledger.recordStopIntent(attempt.attempt.attemptId, now + 1))
      val events = ledger.events(attempt.attempt.attemptId).filter { it.eventType == CallAttemptLedger.EVENT_DISCONNECT_REQUESTED }
      assertEquals(1, events.size)
      assertEquals(CallAttemptLedger.REASON_RING_DEADLINE, events[0].reason)
      assertTrue(events[0].elapsedRealtimeMs >= requireNotNull(ledger.read()).dispatchStartedElapsedMs!!)
      val stopIntent = ledger.events(attempt.attempt.attemptId).single { it.eventType == CallAttemptLedger.EVENT_STOP_INTENT }
      assertEquals(CallAttemptLedger.REASON_USER_STOP, stopIntent.reason)
      assertEquals(now + 1, stopIntent.elapsedRealtimeMs)
      assertFalse(ledger.recordDisconnectRequested(attempt.attempt.attemptId, now + 2, "sensitive_payload"))
    } finally {
      ledger.close()
    }
  }

  fun testOwnerAuthorizationRequiresBothConfirmationsAndCannotBeReplayed() {
    val ledger = newLedger()
    try {
      val authorizationId = UUID.randomUUID().toString()
      assertTrue(ledger.prepareAttempt(authorizationId, false, true) is CallAttemptPreparation.Rejected)
      assertTrue(ledger.prepareAttempt(UUID.randomUUID().toString(), true, false) is CallAttemptPreparation.Rejected)
      assertNull(ledger.read())

      val created = ledger.prepareAttempt(authorizationId, true, true) as CallAttemptPreparation.Created
      assertTrue(ledger.markDispatchStarted(created.attempt.attemptId))
      assertTrue(ledger.markEnded(created.attempt.attemptId))
      val nextAuthorizationId = UUID.randomUUID().toString()
      val nextAttempt = (ledger.prepareAttempt(nextAuthorizationId, true, true) as CallAttemptPreparation.Created).attempt
      assertTrue(ledger.markDispatchStarted(nextAttempt.attemptId))
      assertTrue(ledger.markEnded(nextAttempt.attemptId))
      assertTrue(ledger.prepareAttempt(authorizationId, true, true) is CallAttemptPreparation.Rejected)
    } finally {
      ledger.close()
    }
  }

  private fun newLedger(processEpoch: String = "process-same") = CallAttemptLedger(testContext, TEST_DATABASE_NAME, processEpoch)

  companion object {
    private const val TEST_DATABASE_NAME = "call_attempt_test.db"
    private val ATTEMPT_ID_PATTERN = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
  }
}
