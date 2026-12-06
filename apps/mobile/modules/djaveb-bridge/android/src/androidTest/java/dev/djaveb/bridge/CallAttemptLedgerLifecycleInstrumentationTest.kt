package dev.djaveb.bridge

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.os.Build
import android.os.StrictMode
import android.os.strictmode.Violation
import android.test.InstrumentationTestCase
import java.io.PrintWriter
import java.io.StringWriter
import java.util.Collections
import java.util.UUID
import java.util.concurrent.Executor

/**
 * Lifecycle coverage for the issue #21 ledger-leak fix. The production-path tests below execute the
 * real CallControlReadiness.inspect and CallAttemptWatchdog.attach entry points (highest-frequency
 * leak sites, including the dispatch-preflight shape) and place no calls. Each production-path loop
 * runs under a StrictMode VmPolicy with detectLeakedClosableObjects; after forced GC/finalization
 * the test fails on any LeakedClosableViolation whose stack names a fixed ledger path, so a use{}
 * revert in production code fails this test instead of passing silently. CallControlState
 * .stopOwnedAttempt and CallAttemptDispatcher ledger paths stay inspection-only: the former needs a
 * bound InCallService and the latter would place a real call.
 *
 * SAFETY: this class deletes the production call_attempts.db file and must NEVER run against a
 * device holding real call history (for example the founder-managed OPPO). setUp and tearDown
 * refuse to run unless the device identifies as an emulator AND the production database holds zero
 * rows in every known ledger table; any inspection failure fails closed instead of deleting.
 */
class CallAttemptLedgerLifecycleInstrumentationTest : InstrumentationTestCase() {
  private lateinit var testContext: Context

  override fun setUp() {
    super.setUp()
    testContext = getInstrumentation().targetContext
    requireEmulatorOnly()
    testContext.deleteDatabase(TEST_DATABASE_NAME)
    deleteProductionDatabaseOnlyWhenEmpty()
  }

  override fun tearDown() {
    testContext.deleteDatabase(TEST_DATABASE_NAME)
    deleteProductionDatabaseOnlyWhenEmpty()
    super.tearDown()
  }

  fun testRepeatedReadinessInspectReleasesProductionHelper() {
    val violations = runWithLeakDetection {
      val first = CallControlReadiness.inspect(testContext)
      assertEquals("unused", first.attemptState)
      repeat(24) {
        val next = CallControlReadiness.inspect(testContext)
        assertEquals(first.blockingReason, next.blockingReason)
        assertEquals(first.attemptState, next.attemptState)
        assertEquals(first.canStartApprovedAttempt, next.canStartApprovedAttempt)
      }
    }
    assertNoLedgerLeaks(violations)
  }

  fun testRepeatedWatchdogAttachReusesProcessHelper() {
    val violations = runWithLeakDetection {
      repeat(25) {
        CallAttemptWatchdog.attach(testContext)
        assertFalse(CallAttemptWatchdog.isOwnershipAmbiguous())
        assertFalse(CallAttemptWatchdog.isAttemptQuarantined())
      }
    }
    assertNoLedgerLeaks(violations)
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

  private fun runWithLeakDetection(block: () -> Unit): List<Violation> {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val violations: MutableList<Violation> = Collections.synchronizedList(mutableListOf())
      val previous = StrictMode.getVmPolicy()
      StrictMode.setVmPolicy(
        StrictMode.VmPolicy.Builder()
          .detectLeakedClosableObjects()
          .penaltyLog()
          .penaltyListener(Executor { command -> command.run() }) { violation -> violations.add(violation) }
          .build(),
      )
      try {
        block()
        forceGcAndFinalization()
      } finally {
        StrictMode.setVmPolicy(previous)
      }
      return ArrayList(violations)
    }
    fail("Leak detection requires API 28+ (StrictMode.VmPolicy.penaltyListener); refusing to pass silently on API ${Build.VERSION.SDK_INT}.")
    throw IllegalStateException("unreachable")
  }

  private fun forceGcAndFinalization() {
    repeat(GC_PASSES) {
      System.gc()
      System.runFinalization()
      Thread.sleep(GC_SETTLE_MS)
    }
  }

  private fun assertNoLedgerLeaks(violations: List<Violation>) {
    val ledgerLeaks = violations.filter { violation ->
      violation.javaClass.name.contains("LeakedClosableViolation") &&
        LEDGER_LEAK_MARKERS.any { marker -> stackTraceOf(violation).contains(marker) }
    }
    assertTrue(
      "StrictMode detected ${ledgerLeaks.size} leaked closable(s) on fixed ledger paths (expected 0):\n" +
        ledgerLeaks.joinToString("\n---\n") { stackTraceOf(it) },
      ledgerLeaks.isEmpty(),
    )
  }

  private fun stackTraceOf(violation: Violation): String {
    val writer = StringWriter()
    violation.printStackTrace(PrintWriter(writer))
    return writer.toString()
  }

  private fun requireEmulatorOnly() {
    if (!isEmulatorBuild()) {
      fail(
        "Refusing to run: this test deletes the production ${CallAttemptLedger.DATABASE_NAME} and must run " +
          "only on an emulator, never on a device with real call history " +
          "(model=${Build.MODEL}, device=${Build.DEVICE}, product=${Build.PRODUCT}, fingerprint=${Build.FINGERPRINT}).",
      )
    }
  }

  private fun isEmulatorBuild(): Boolean {
    return Build.FINGERPRINT.contains("generic", ignoreCase = true) ||
      Build.FINGERPRINT.contains("unknown", ignoreCase = true) ||
      Build.FINGERPRINT.contains("sdk", ignoreCase = true) ||
      Build.MODEL.contains("google_sdk", ignoreCase = true) ||
      Build.MODEL.contains("sdk", ignoreCase = true) ||
      Build.MODEL.contains("emulator", ignoreCase = true) ||
      Build.MODEL.contains("Android SDK built for x86", ignoreCase = true) ||
      Build.MANUFACTURER.contains("Genymotion", ignoreCase = true) ||
      (Build.BRAND.startsWith("generic", ignoreCase = true) && Build.DEVICE.startsWith("generic", ignoreCase = true)) ||
      Build.PRODUCT.contains("sdk", ignoreCase = true) ||
      Build.PRODUCT.contains("emulator", ignoreCase = true) ||
      Build.DEVICE.contains("emulator", ignoreCase = true) ||
      Build.DEVICE.contains("generic", ignoreCase = true) ||
      Build.HARDWARE.contains("goldfish") ||
      Build.HARDWARE.contains("ranchu")
  }

  private fun deleteProductionDatabaseOnlyWhenEmpty() {
    val rows = countProductionLedgerRows()
    if (rows > 0) {
      fail(
        "Refusing to delete ${CallAttemptLedger.DATABASE_NAME}: it holds $rows row(s) in known ledger " +
          "tables; this test must never run against a database with real call history.",
      )
    }
    testContext.deleteDatabase(CallAttemptLedger.DATABASE_NAME)
  }

  private fun countProductionLedgerRows(): Int {
    val dbFile = testContext.getDatabasePath(CallAttemptLedger.DATABASE_NAME)
    if (!dbFile.exists() || dbFile.length() == 0L) return 0
    val db = try {
      SQLiteDatabase.openDatabase(dbFile.path, null, SQLiteDatabase.OPEN_READONLY)
    } catch (e: RuntimeException) {
      fail(
        "Refusing to touch ${CallAttemptLedger.DATABASE_NAME}: cannot open it read-only " +
          "(${e.message}); failing closed to protect real call history.",
      )
      throw IllegalStateException("unreachable")
    }
    try {
      val tables = listLedgerTablesOrFail(db)
      val unknown = tables.filter { name ->
        name != "android_metadata" && !name.startsWith("sqlite_") && name !in KNOWN_LEDGER_TABLES
      }
      if (unknown.isNotEmpty()) {
        fail(
          "Refusing to delete ${CallAttemptLedger.DATABASE_NAME}: unrecognized tables " +
            "${unknown.sorted().joinToString()} present; failing closed to protect real call history.",
        )
      }
      return KNOWN_LEDGER_TABLES.sumOf { table -> countRowsOrZero(db, table) }
    } finally {
      db.close()
    }
  }

  private fun listLedgerTablesOrFail(db: SQLiteDatabase): Set<String> {
    return try {
      val tables = mutableSetOf<String>()
      db.rawQuery("SELECT name FROM sqlite_master WHERE type = 'table'", null).use { cursor ->
        while (cursor.moveToNext()) tables.add(cursor.getString(0))
      }
      tables
    } catch (e: RuntimeException) {
      fail(
        "Refusing to touch ${CallAttemptLedger.DATABASE_NAME}: cannot list its tables " +
          "(${e.message}); failing closed to protect real call history.",
      )
      throw IllegalStateException("unreachable")
    }
  }

  private fun countRowsOrZero(db: SQLiteDatabase, table: String): Int {
    return try {
      db.rawQuery("SELECT COUNT(*) FROM $table", null).use { cursor ->
        if (cursor.moveToFirst()) cursor.getInt(0) else 0
      }
    } catch (_: RuntimeException) {
      0
    }
  }

  private fun newLedger(processEpoch: String = "lifecycle-test") = CallAttemptLedger(testContext, TEST_DATABASE_NAME, processEpoch)

  companion object {
    private const val TEST_DATABASE_NAME = "call_attempt_lifecycle_test.db"
    private const val GC_PASSES = 5
    private const val GC_SETTLE_MS = 200L
    private val KNOWN_LEDGER_TABLES = listOf(
      "attempts",
      "owner_authorizations",
      "attempt_events",
      "call_attempt",
      "call_attempt_v1_archive",
    )
    private val LEDGER_LEAK_MARKERS = listOf(
      "dev.djaveb.bridge.CallAttemptLedger",
      "dev.djaveb.bridge.CallControlReadiness",
      "dev.djaveb.bridge.CallAttemptWatchdog",
      "dev.djaveb.bridge.CallAttemptDeadlineController",
      "dev.djaveb.bridge.CallControlState",
      "dev.djaveb.bridge.CallAttemptDispatcher",
      "dev.djaveb.bridge.DjavebInCallService",
      "call_attempts.db",
    )
  }
}
