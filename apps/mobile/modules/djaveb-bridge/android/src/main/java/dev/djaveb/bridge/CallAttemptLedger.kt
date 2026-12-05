package dev.djaveb.bridge

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.os.SystemClock
import android.provider.Settings
import java.util.UUID

internal data class CallAttempt(
  val attemptId: String,
  val state: String,
  val preparedElapsedMs: Long,
  val dispatchStartedElapsedMs: Long?,
  val connectedElapsedMs: Long?,
  val finishedElapsedMs: Long?,
  val bootCount: Int,
  val processEpoch: String,
)

internal sealed interface CallAttemptPreparation {
  data class Created(val attempt: CallAttempt) : CallAttemptPreparation
  data class Existing(val attempt: CallAttempt) : CallAttemptPreparation
  data object Rejected : CallAttemptPreparation
}

internal data class CallAttemptEvent(
  val attemptId: String,
  val eventType: String,
  val elapsedRealtimeMs: Long,
  val reason: String,
)

internal class CallAttemptLedger(
  context: Context,
  databaseName: String = DATABASE_NAME,
  private val processEpoch: String = UUID.randomUUID().toString(),
) : SQLiteOpenHelper(context, databaseName, null, DATABASE_VERSION) {
  private val applicationContext = context.applicationContext

  override fun onCreate(db: SQLiteDatabase) = createSchema(db)

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
    if (oldVersion < 2) migrateV1ToV2(db)
  }

  @Synchronized
  fun read(): CallAttempt? = readableDatabase.rawQuery("SELECT * FROM attempts ORDER BY _id DESC LIMIT 1", null).use { cursor ->
    if (cursor.moveToFirst()) cursor.toAttempt() else null
  }

  @Synchronized
  fun read(attemptId: String): CallAttempt? = readableDatabase.query(
    "attempts", null, "attempt_id = ?", arrayOf(attemptId), null, null, "_id DESC", "1",
  ).use { cursor -> if (cursor.moveToFirst()) cursor.toAttempt() else null }

  @Synchronized
  fun events(attemptId: String): List<CallAttemptEvent> = readableDatabase.query(
    "attempt_events", arrayOf("attempt_id", "event_type", "elapsed_realtime_ms", "reason"),
    "attempt_id = ?", arrayOf(attemptId), null, null, "_id ASC",
  ).use { cursor -> buildList { while (cursor.moveToNext()) add(cursor.toEvent()) } }

  @Synchronized
  fun prepareAttempt(
    authorizationId: String,
    ownerAcknowledged: Boolean,
    finalConfirmationAccepted: Boolean,
  ): CallAttemptPreparation {
    if (!ownerAcknowledged || !finalConfirmationAccepted || !UUID_PATTERN.matches(authorizationId)) return CallAttemptPreparation.Rejected
    val bootCount = readBootCount(applicationContext) ?: return CallAttemptPreparation.Rejected
    val db = writableDatabase
    db.beginTransaction()
    try {
      val existing = latestBlockingAttempt(db)
      if (existing != null) {
        db.setTransactionSuccessful()
        return CallAttemptPreparation.Existing(existing)
      }
      val auth = ContentValues().apply {
        put("authorization_id", authorizationId)
        put("issued_elapsed_ms", SystemClock.elapsedRealtime())
        put("consumed", 1)
      }
      if (db.insertOrThrow("owner_authorizations", null, auth) < 0L) return CallAttemptPreparation.Rejected
      val now = SystemClock.elapsedRealtime()
      val attemptId = UUID.randomUUID().toString()
      val attemptValues = ContentValues().apply {
        put("attempt_id", attemptId)
        put("authorization_id", authorizationId)
        put("state", PREPARED)
        put("prepared_elapsed_ms", now)
        put("boot_count", bootCount)
        put("process_epoch", processEpoch)
      }
      db.insertOrThrow("attempts", null, attemptValues)
      appendEvent(db, attemptId, EVENT_OWNER_AUTHORIZED, now, REASON_OWNER_CONFIRMED)
      db.setTransactionSuccessful()
      return CallAttemptPreparation.Created(requireNotNull(readWithin(db, attemptId)))
    } catch (_: android.database.sqlite.SQLiteConstraintException) {
      return CallAttemptPreparation.Rejected
    } finally {
      db.endTransaction()
    }
  }

  @Synchronized
  fun markDispatchStarted(attemptId: String): Boolean = transition(attemptId, PREPARED, DISPATCHING) { values, now ->
    values.put("dispatch_started_elapsed_ms", now)
  }

  @Synchronized
  fun markConnected(attemptId: String): Boolean = transition(attemptId, DISPATCHING, ACTIVE) { values, now ->
    values.put("connected_elapsed_ms", now)
  }

  @Synchronized
  fun markTerminating(attemptId: String): Boolean = transition(attemptId, setOf(DISPATCHING, ACTIVE, QUARANTINED), TERMINATING)

  @Synchronized
  fun recordDisconnectRequested(attemptId: String, elapsedRealtimeMs: Long, reason: String): Boolean {
    if (reason !in setOf(REASON_RING_DEADLINE, REASON_TOTAL_DEADLINE, REASON_USER_STOP, REASON_RECOVERY)) return false
    val db = writableDatabase
    db.beginTransaction()
    return try {
      val current = readWithin(db, attemptId) ?: return false
      if (current.finishedElapsedMs != null || elapsedRealtimeMs < (current.dispatchStartedElapsedMs ?: return false)) return false
      val values = ContentValues().apply { put("state", TERMINATING) }
      if (db.update("attempts", values, "attempt_id = ? AND state IN (?, ?, ?, ?)", arrayOf(attemptId, DISPATCHING, ACTIVE, QUARANTINED, TERMINATING)) != 1) return false
      appendEvent(db, attemptId, EVENT_DISCONNECT_REQUESTED, elapsedRealtimeMs, reason)
      db.setTransactionSuccessful()
      true
    } finally {
      db.endTransaction()
    }
  }

  @Synchronized
  fun recordStopIntent(attemptId: String, elapsedRealtimeMs: Long): Boolean {
    val db = writableDatabase
    db.beginTransaction()
    return try {
      val attempt = readWithin(db, attemptId) ?: return false
      if (attempt.finishedElapsedMs != null || elapsedRealtimeMs < (attempt.dispatchStartedElapsedMs ?: return false)) return false
      appendEvent(db, attemptId, EVENT_STOP_INTENT, elapsedRealtimeMs, REASON_USER_STOP)
      db.setTransactionSuccessful()
      true
    } finally {
      db.endTransaction()
    }
  }

  @Synchronized
  fun markEnded(attemptId: String): Boolean = finish(attemptId, ENDED_CONFIRMED)

  @Synchronized
  fun markFailed(attemptId: String): Boolean = finish(attemptId, FAILED_CONFIRMED)

  @Synchronized
  fun markQuarantined(attemptId: String): Boolean = transition(attemptId, setOf(DISPATCHING, ACTIVE, TERMINATING), QUARANTINED)

  @Synchronized
  fun quarantineInterruptedAttempt(): CallAttempt? {
    val db = writableDatabase
    db.beginTransaction()
    return try {
      val attempt = latestBlockingAttempt(db) ?: return null
      if (attempt.state == PREPARED || attempt.state == DISPATCHING || attempt.state == ACTIVE || attempt.state == TERMINATING) {
        db.update("attempts", ContentValues().apply { put("state", QUARANTINED) }, "attempt_id = ?", arrayOf(attempt.attemptId))
        appendEvent(db, attempt.attemptId, EVENT_QUARANTINED, SystemClock.elapsedRealtime(), REASON_PROCESS_RECOVERY)
      }
      db.setTransactionSuccessful()
      readWithin(db, attempt.attemptId)
    } finally {
      db.endTransaction()
    }
  }

  private fun finish(attemptId: String, state: String): Boolean {
    val db = writableDatabase
    db.beginTransaction()
    return try {
      val now = SystemClock.elapsedRealtime()
      val values = ContentValues().apply { put("state", state); put("finished_elapsed_ms", now) }
      val updated = db.update("attempts", values, "attempt_id = ? AND finished_elapsed_ms IS NULL AND state IN (?, ?, ?, ?)", arrayOf(attemptId, DISPATCHING, ACTIVE, TERMINATING, QUARANTINED))
      if (updated != 1) return false
      appendEvent(db, attemptId, EVENT_FINISHED, now, if (state == FAILED_CONFIRMED) REASON_RECOVERY else REASON_CONFIRMED_END)
      db.setTransactionSuccessful()
      true
    } finally {
      db.endTransaction()
    }
  }

  private fun transition(attemptId: String, from: String, to: String, update: (ContentValues, Long) -> Unit = { _, _ -> }): Boolean =
    transition(attemptId, setOf(from), to, update)

  private fun transition(attemptId: String, from: Set<String>, to: String, update: (ContentValues, Long) -> Unit = { _, _ -> }): Boolean {
    val db = writableDatabase
    db.beginTransaction()
    return try {
      val now = SystemClock.elapsedRealtime()
      val values = ContentValues().apply { put("state", to); update(this, now) }
      val placeholders = from.joinToString(",") { "?" }
      val args = arrayOf(attemptId, *from.toTypedArray())
      if (db.update("attempts", values, "attempt_id = ? AND state IN ($placeholders) AND finished_elapsed_ms IS NULL", args) != 1) return false
      appendEvent(db, attemptId, "state_$to", now, REASON_STATE_TRANSITION)
      db.setTransactionSuccessful()
      true
    } finally {
      db.endTransaction()
    }
  }

  private fun latestBlockingAttempt(db: SQLiteDatabase): CallAttempt? = db.rawQuery(
    "SELECT * FROM attempts WHERE finished_elapsed_ms IS NULL OR state = ? ORDER BY _id DESC LIMIT 1", arrayOf(QUARANTINED),
  ).use { cursor -> if (cursor.moveToFirst()) cursor.toAttempt() else null }

  private fun readWithin(db: SQLiteDatabase, attemptId: String): CallAttempt? = db.query(
    "attempts", null, "attempt_id = ?", arrayOf(attemptId), null, null, "_id DESC", "1",
  ).use { cursor -> if (cursor.moveToFirst()) cursor.toAttempt() else null }

  private fun appendEvent(db: SQLiteDatabase, id: String, type: String, elapsedMs: Long, reason: String) {
    db.insertOrThrow("attempt_events", null, ContentValues().apply {
      put("attempt_id", id); put("event_type", type); put("elapsed_realtime_ms", elapsedMs); put("reason", reason)
    })
  }

  private fun Cursor.toAttempt() = CallAttempt(
    getString(getColumnIndexOrThrow("attempt_id")), getString(getColumnIndexOrThrow("state")),
    getLong(getColumnIndexOrThrow("prepared_elapsed_ms")), nullableLong("dispatch_started_elapsed_ms"),
    nullableLong("connected_elapsed_ms"), nullableLong("finished_elapsed_ms"),
    getInt(getColumnIndexOrThrow("boot_count")), getString(getColumnIndexOrThrow("process_epoch")),
  )

  private fun Cursor.toEvent() = CallAttemptEvent(
    getString(0), getString(1), getLong(2), getString(3),
  )

  private fun Cursor.nullableLong(name: String): Long? = getColumnIndexOrThrow(name).let { index -> if (isNull(index)) null else getLong(index) }

  companion object {
    const val PREPARED = "prepared"
    const val DISPATCHING = "dispatching"
    const val ACTIVE = "active"
    const val TERMINATING = "terminating"
    const val QUARANTINED = "quarantined"
    const val ENDED_CONFIRMED = "ended_confirmed"
    const val FAILED_CONFIRMED = "failed_confirmed"
    const val EVENT_DISCONNECT_REQUESTED = "disconnect_requested"
    const val EVENT_STOP_INTENT = "stop_intent"
    const val REASON_RING_DEADLINE = "ring_deadline"
    const val REASON_TOTAL_DEADLINE = "total_deadline"
    const val REASON_USER_STOP = "user_stop"
    const val REASON_RECOVERY = "recovery"
    private const val REASON_OWNER_CONFIRMED = "owner_confirmed"
    private const val REASON_PROCESS_RECOVERY = "process_recovery"
    private const val REASON_STATE_TRANSITION = "state_transition"
    private const val REASON_CONFIRMED_END = "confirmed_end"
    private const val EVENT_OWNER_AUTHORIZED = "owner_authorized"
    private const val EVENT_QUARANTINED = "quarantined"
    private const val EVENT_FINISHED = "finished"
    internal const val DATABASE_NAME = "call_attempts.db"
    private const val DATABASE_VERSION = 2
    private val UUID_PATTERN = Regex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")

    internal fun readBootCount(context: Context): Int? = try {
      Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, -1).takeIf { it >= 0 }
    } catch (_: RuntimeException) {
      null
    }

    private fun createSchema(db: SQLiteDatabase) {
      db.execSQL("CREATE TABLE attempts (_id INTEGER PRIMARY KEY AUTOINCREMENT, attempt_id TEXT NOT NULL UNIQUE, authorization_id TEXT NOT NULL UNIQUE, state TEXT NOT NULL, prepared_elapsed_ms INTEGER NOT NULL, dispatch_started_elapsed_ms INTEGER, connected_elapsed_ms INTEGER, finished_elapsed_ms INTEGER, boot_count INTEGER NOT NULL CHECK(boot_count >= 0), process_epoch TEXT NOT NULL)")
      db.execSQL("CREATE TABLE owner_authorizations (_id INTEGER PRIMARY KEY AUTOINCREMENT, authorization_id TEXT NOT NULL UNIQUE, issued_elapsed_ms INTEGER NOT NULL, consumed INTEGER NOT NULL CHECK(consumed = 1))")
      db.execSQL("CREATE TABLE attempt_events (_id INTEGER PRIMARY KEY AUTOINCREMENT, attempt_id TEXT NOT NULL, event_type TEXT NOT NULL, elapsed_realtime_ms INTEGER NOT NULL, reason TEXT NOT NULL)")
      db.execSQL("CREATE INDEX attempt_events_attempt_idx ON attempt_events(attempt_id, _id)")
    }

    private fun migrateV1ToV2(db: SQLiteDatabase) {
      val oldExists = db.rawQuery("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'call_attempt'", null).use { it.moveToFirst() }
      if (oldExists) db.execSQL("ALTER TABLE call_attempt RENAME TO call_attempt_v1_archive")
      createSchema(db)
      if (!oldExists) return
      val columns = db.rawQuery("PRAGMA table_info(call_attempt_v1_archive)", null).use { cursor ->
        buildSet { while (cursor.moveToNext()) add(cursor.getString(cursor.getColumnIndexOrThrow("name"))) }
      }
      val requiredColumns = setOf("_id", "attempt_id", "state", "prepared_elapsed_ms", "dispatch_started_elapsed_ms", "connected_elapsed_ms", "finished_elapsed_ms", "boot_count", "process_epoch")
      val missingColumns = requiredColumns - columns
      check(missingColumns.isEmpty()) { "Unsupported v1 call attempt schema; missing ${missingColumns.sorted().joinToString()}" }
      db.execSQL("INSERT INTO attempts (_id, attempt_id, authorization_id, state, prepared_elapsed_ms, dispatch_started_elapsed_ms, connected_elapsed_ms, finished_elapsed_ms, boot_count, process_epoch) SELECT _id, attempt_id, 'migrated-' || attempt_id, state, prepared_elapsed_ms, dispatch_started_elapsed_ms, connected_elapsed_ms, finished_elapsed_ms, boot_count, process_epoch FROM call_attempt_v1_archive")
    }
  }
}
