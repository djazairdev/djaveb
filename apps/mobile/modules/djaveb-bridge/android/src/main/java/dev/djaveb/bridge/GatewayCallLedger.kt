package dev.djaveb.bridge

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

internal data class GatewayCallRecord(
  val commandId: String,
  val runId: String,
  val kind: String,
  val leaseId: String,
  val leaseGeneration: Int,
  val sessionGeneration: Int,
  val expiresAtMs: Long,
  val outcome: String?,
  val reasonCode: String?,
  val observedState: String?,
  val lastFromState: String?,
  val lastToState: String?,
  val observedAtMs: Long?,
)

internal sealed interface GatewayCallClaimResult {
  data object Claimed : GatewayCallClaimResult
  data class Duplicate(val record: GatewayCallRecord) : GatewayCallClaimResult
}

internal data class GatewayCallAck(
  val commandId: String,
  val runId: String,
  val leaseId: String,
  val leaseGeneration: Int,
  val sessionGeneration: Int,
  val outcome: String,
  val reasonCode: String?,
  val observedState: String,
)

internal data class GatewayCallLifecycleReport(
  val commandId: String,
  val runId: String,
  val leaseId: String,
  val leaseGeneration: Int,
  val sessionGeneration: Int,
  val fromState: String,
  val toState: String,
  val observedAtMs: Long,
)

internal data class GatewayCallRecovery(
  val ambiguousCommandIds: List<String>,
  val quarantineSet: Boolean,
)

internal interface GatewayCallStore {
  fun claim(command: GatewayCallCommand, nowMs: Long): GatewayCallClaimResult
  fun recordOutcome(commandId: String, outcome: String, reasonCode: String?, observedState: String): Boolean
  fun requeueAck(commandId: String)
  fun recordLifecycle(commandId: String, fromState: String, toState: String, observedAtMs: Long): Boolean
  fun clearLifecycleChain(commandId: String)
  fun pendingAcks(): List<GatewayCallAck>
  fun pendingLifecycles(): List<GatewayCallLifecycleReport>
  fun acknowledgeAck(commandId: String)
  fun acknowledgeLifecycle(commandId: String)
  fun runLease(runId: String): GatewayRunLease?
  fun storeRunLease(runId: String, leaseId: String, leaseGeneration: Int)
  fun maxSessionGeneration(): Int
  fun updateMaxSessionGeneration(generation: Int)
  fun isQuarantined(): Boolean
  fun setQuarantined(quarantined: Boolean)
  fun acceptedDialForRun(runId: String): GatewayCallRecord?
  fun find(commandId: String): GatewayCallRecord?
  fun hasInflightDial(): Boolean
  fun recoverUnfinished(): GatewayCallRecovery
  fun close()
}

internal class GatewayCallLedger(
  context: Context,
  databaseName: String = DATABASE_NAME,
) : SQLiteOpenHelper(context, databaseName, null, DATABASE_VERSION), GatewayCallStore {
  override fun onCreate(database: SQLiteDatabase) {
    database.execSQL(
      "CREATE TABLE $COMMAND_TABLE (command_id TEXT PRIMARY KEY NOT NULL, run_id TEXT NOT NULL, kind TEXT NOT NULL," +
        " lease_id TEXT NOT NULL, lease_generation INTEGER NOT NULL, session_generation INTEGER NOT NULL," +
        " expires_at INTEGER NOT NULL, outcome TEXT, reason_code TEXT, observed_state TEXT," +
        " last_from_state TEXT, last_to_state TEXT, observed_at INTEGER," +
        " ack_acked INTEGER NOT NULL DEFAULT 0, lifecycle_acked INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)",
    )
    database.execSQL("CREATE INDEX idx_call_command_run ON $COMMAND_TABLE (run_id)")
    database.execSQL(
      "CREATE TABLE $LIFECYCLE_TABLE (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, command_id TEXT NOT NULL," +
        " from_state TEXT NOT NULL, to_state TEXT NOT NULL, observed_at INTEGER NOT NULL, acked INTEGER NOT NULL DEFAULT 0)",
    )
    database.execSQL("CREATE INDEX idx_call_lifecycle_command ON $LIFECYCLE_TABLE (command_id)")
    database.execSQL(
      "CREATE TABLE $RUN_LEASE_TABLE (run_id TEXT PRIMARY KEY NOT NULL, lease_id TEXT NOT NULL, lease_generation INTEGER NOT NULL)",
    )
    database.execSQL("CREATE TABLE $META_TABLE (key TEXT PRIMARY KEY NOT NULL, value_int INTEGER NOT NULL)")
  }

  override fun onUpgrade(database: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
    if (oldVersion != newVersion) throw IllegalStateException("Unsupported gateway call ledger version.")
  }

  override fun claim(command: GatewayCallCommand, nowMs: Long): GatewayCallClaimResult {
    val values = ContentValues().apply {
      put("command_id", command.commandId)
      put("run_id", command.runId)
      put("kind", command.kind)
      put("lease_id", command.leaseId)
      put("lease_generation", command.leaseGeneration)
      put("session_generation", command.sessionGeneration)
      put("expires_at", command.expiresAtMs)
      put("created_at", nowMs)
    }
    val database = writableDatabase
    val inserted = database.insertWithOnConflict(COMMAND_TABLE, null, values, SQLiteDatabase.CONFLICT_IGNORE)
    if (inserted != -1L) return GatewayCallClaimResult.Claimed
    return GatewayCallClaimResult.Duplicate(requireNotNull(readRecord(database, command.commandId)))
  }

  override fun recordOutcome(commandId: String, outcome: String, reasonCode: String?, observedState: String): Boolean {
    require(GatewayCallPolicy.outcomes.contains(outcome))
    val values = ContentValues().apply {
      put("outcome", outcome)
      put("reason_code", reasonCode)
      put("observed_state", observedState)
      put("ack_acked", 0)
    }
    return writableDatabase.update(COMMAND_TABLE, values, "command_id = ? AND outcome IS NULL", arrayOf(commandId)) == 1
  }

  override fun requeueAck(commandId: String) {
    writableDatabase.execSQL(
      "UPDATE $COMMAND_TABLE SET ack_acked = 0 WHERE command_id = ? AND outcome IS NOT NULL",
      arrayOf(commandId),
    )
  }

  override fun recordLifecycle(commandId: String, fromState: String, toState: String, observedAtMs: Long): Boolean {
    val database = writableDatabase
    val head = ContentValues().apply {
      put("last_from_state", fromState)
      put("last_to_state", toState)
      put("observed_at", observedAtMs)
      put("lifecycle_acked", 0)
    }
    if (database.update(COMMAND_TABLE, head, "command_id = ?", arrayOf(commandId)) != 1) return false
    val queued = ContentValues().apply {
      put("command_id", commandId)
      put("from_state", fromState)
      put("to_state", toState)
      put("observed_at", observedAtMs)
      put("acked", 0)
    }
    database.insertOrThrow(LIFECYCLE_TABLE, null, queued)
    return true
  }

  override fun clearLifecycleChain(commandId: String) {
    val database = writableDatabase
    val values = ContentValues().apply {
      putNull("last_from_state")
      putNull("last_to_state")
      putNull("observed_at")
      put("lifecycle_acked", 1)
    }
    database.update(COMMAND_TABLE, values, "command_id = ?", arrayOf(commandId))
    database.delete(LIFECYCLE_TABLE, "command_id = ?", arrayOf(commandId))
  }

  override fun pendingAcks(): List<GatewayCallAck> {
    val acks = mutableListOf<GatewayCallAck>()
    readableDatabase.query(
      COMMAND_TABLE,
      arrayOf("command_id", "run_id", "lease_id", "lease_generation", "session_generation", "outcome", "reason_code", "observed_state"),
      "outcome IS NOT NULL AND ack_acked = 0",
      null, null, null, "created_at ASC",
    ).use { cursor ->
      while (cursor.moveToNext()) {
        val reasonIndex = cursor.getColumnIndexOrThrow("reason_code")
        acks.add(
          GatewayCallAck(
            commandId = cursor.getString(0),
            runId = cursor.getString(1),
            leaseId = cursor.getString(2),
            leaseGeneration = cursor.getInt(3),
            sessionGeneration = cursor.getInt(4),
            outcome = cursor.getString(5),
            reasonCode = if (cursor.isNull(reasonIndex)) null else cursor.getString(reasonIndex),
            observedState = cursor.getString(7),
          ),
        )
      }
    }
    return acks
  }

  override fun pendingLifecycles(): List<GatewayCallLifecycleReport> {
    val reports = mutableListOf<GatewayCallLifecycleReport>()
    readableDatabase.rawQuery(
      "SELECT c.command_id, c.run_id, c.lease_id, c.lease_generation, c.session_generation," +
        " q.from_state, q.to_state, q.observed_at FROM $LIFECYCLE_TABLE q" +
        " JOIN $COMMAND_TABLE c ON c.command_id = q.command_id WHERE q.acked = 0 ORDER BY q.id ASC",
      null,
    ).use { cursor ->
      while (cursor.moveToNext()) {
        reports.add(
          GatewayCallLifecycleReport(
            commandId = cursor.getString(0),
            runId = cursor.getString(1),
            leaseId = cursor.getString(2),
            leaseGeneration = cursor.getInt(3),
            sessionGeneration = cursor.getInt(4),
            fromState = cursor.getString(5),
            toState = cursor.getString(6),
            observedAtMs = cursor.getLong(7),
          ),
        )
      }
    }
    return reports
  }

  override fun acknowledgeAck(commandId: String) {
    writableDatabase.execSQL(
      "UPDATE $COMMAND_TABLE SET ack_acked = 1 WHERE command_id = ? AND outcome IS NOT NULL",
      arrayOf(commandId),
    )
  }

  override fun acknowledgeLifecycle(commandId: String) {
    writableDatabase.execSQL(
      "UPDATE $LIFECYCLE_TABLE SET acked = 1 WHERE id =" +
        " (SELECT id FROM $LIFECYCLE_TABLE WHERE command_id = ? AND acked = 0 ORDER BY id ASC LIMIT 1)",
      arrayOf(commandId),
    )
  }

  override fun runLease(runId: String): GatewayRunLease? {
    readableDatabase.query(RUN_LEASE_TABLE, arrayOf("lease_id", "lease_generation"), "run_id = ?", arrayOf(runId), null, null, null)
      .use { cursor ->
        if (!cursor.moveToFirst()) return null
        return GatewayRunLease(cursor.getString(0), cursor.getInt(1))
      }
  }

  override fun storeRunLease(runId: String, leaseId: String, leaseGeneration: Int) {
    val values = ContentValues().apply {
      put("run_id", runId)
      put("lease_id", leaseId)
      put("lease_generation", leaseGeneration)
    }
    writableDatabase.insertWithOnConflict(RUN_LEASE_TABLE, null, values, SQLiteDatabase.CONFLICT_REPLACE)
  }

  override fun maxSessionGeneration(): Int = readMeta(MAX_SESSION_GENERATION_KEY)

  override fun updateMaxSessionGeneration(generation: Int) {
    if (generation > readMeta(MAX_SESSION_GENERATION_KEY)) writeMeta(MAX_SESSION_GENERATION_KEY, generation)
  }

  override fun isQuarantined(): Boolean = readMeta(QUARANTINED_KEY) == 1

  override fun setQuarantined(quarantined: Boolean) {
    writeMeta(QUARANTINED_KEY, if (quarantined) 1 else 0)
  }

  override fun acceptedDialForRun(runId: String): GatewayCallRecord? {
    readableDatabase.query(
      COMMAND_TABLE, null, "run_id = ? AND kind = ? AND outcome = ?",
      arrayOf(runId, GatewayCallPolicy.KIND_DIAL, GatewayCallPolicy.OUTCOME_ACCEPTED), null, null, "created_at ASC", "1",
    ).use { cursor ->
      if (!cursor.moveToFirst()) return null
      return recordFromCursor(cursor)
    }
  }

  override fun find(commandId: String): GatewayCallRecord? = readRecord(readableDatabase, commandId)

  override fun hasInflightDial(): Boolean {
    readableDatabase.query(
      COMMAND_TABLE, arrayOf("command_id"),
      "kind = ? AND outcome = ? AND (last_to_state IS NULL OR last_to_state NOT IN (?, ?, ?))",
      arrayOf(
        GatewayCallPolicy.KIND_DIAL, GatewayCallPolicy.OUTCOME_ACCEPTED,
        "cleanup_confirmed", "cleanup_unconfirmed", "quarantined",
      ),
      null, null, null, "1",
    ).use { cursor -> return cursor.moveToFirst() }
  }

  override fun recoverUnfinished(): GatewayCallRecovery {
    val database = writableDatabase
    val ambiguousIds = mutableListOf<String>()
    var quarantine = false
    database.query(COMMAND_TABLE, arrayOf("command_id", "kind", "outcome", "last_to_state"), "outcome IS NULL", null, null, null, null)
      .use { cursor ->
        while (cursor.moveToNext()) {
          ambiguousIds.add(cursor.getString(0))
        }
      }
    for (commandId in ambiguousIds) {
      val values = ContentValues().apply {
        put("outcome", GatewayCallPolicy.OUTCOME_AMBIGUOUS)
        putNull("reason_code")
        put("observed_state", "ambiguous")
        put("ack_acked", 0)
      }
      database.update(COMMAND_TABLE, values, "command_id = ? AND outcome IS NULL", arrayOf(commandId))
      clearLifecycleChain(commandId)
    }
    if (ambiguousIds.isNotEmpty()) quarantine = true
    val inflight = mutableListOf<String>()
    database.query(
      COMMAND_TABLE, arrayOf("command_id"),
      "kind = ? AND outcome = ? AND (last_to_state IS NULL OR last_to_state NOT IN (?, ?, ?))",
      arrayOf(
        GatewayCallPolicy.KIND_DIAL, GatewayCallPolicy.OUTCOME_ACCEPTED,
        "cleanup_confirmed", "cleanup_unconfirmed", "quarantined",
      ),
      null, null, null,
    ).use { cursor ->
      while (cursor.moveToNext()) {
        inflight.add(cursor.getString(0))
      }
    }
    for (commandId in inflight) {
      clearLifecycleChain(commandId)
    }
    if (inflight.isNotEmpty()) quarantine = true
    if (quarantine) setQuarantined(true)
    return GatewayCallRecovery(ambiguousIds, quarantine)
  }

  override fun close() {
    super.close()
  }

  private fun readRecord(database: SQLiteDatabase, commandId: String): GatewayCallRecord? {
    database.query(COMMAND_TABLE, null, "command_id = ?", arrayOf(commandId), null, null, null).use { cursor ->
      if (!cursor.moveToFirst()) return null
      return recordFromCursor(cursor)
    }
  }

  private fun recordFromCursor(cursor: android.database.Cursor): GatewayCallRecord {
    fun text(name: String): String? {
      val index = cursor.getColumnIndexOrThrow(name)
      return if (cursor.isNull(index)) null else cursor.getString(index)
    }
    val observedAtIndex = cursor.getColumnIndexOrThrow("observed_at")
    return GatewayCallRecord(
      commandId = cursor.getString(cursor.getColumnIndexOrThrow("command_id")),
      runId = cursor.getString(cursor.getColumnIndexOrThrow("run_id")),
      kind = cursor.getString(cursor.getColumnIndexOrThrow("kind")),
      leaseId = cursor.getString(cursor.getColumnIndexOrThrow("lease_id")),
      leaseGeneration = cursor.getInt(cursor.getColumnIndexOrThrow("lease_generation")),
      sessionGeneration = cursor.getInt(cursor.getColumnIndexOrThrow("session_generation")),
      expiresAtMs = cursor.getLong(cursor.getColumnIndexOrThrow("expires_at")),
      outcome = text("outcome"),
      reasonCode = text("reason_code"),
      observedState = text("observed_state"),
      lastFromState = text("last_from_state"),
      lastToState = text("last_to_state"),
      observedAtMs = if (cursor.isNull(observedAtIndex)) null else cursor.getLong(observedAtIndex),
    )
  }

  private fun readMeta(key: String): Int {
    readableDatabase.query(META_TABLE, arrayOf("value_int"), "key = ?", arrayOf(key), null, null, null).use { cursor ->
      if (!cursor.moveToFirst()) return 0
      return cursor.getInt(0)
    }
  }

  private fun writeMeta(key: String, value: Int) {
    val values = ContentValues().apply {
      put("key", key)
      put("value_int", value)
    }
    writableDatabase.insertWithOnConflict(META_TABLE, null, values, SQLiteDatabase.CONFLICT_REPLACE)
  }

  private companion object {
    const val DATABASE_NAME = "managed_gateway_calls.db"
    const val DATABASE_VERSION = 1
    const val COMMAND_TABLE = "gateway_call_command"
    const val LIFECYCLE_TABLE = "gateway_call_lifecycle"
    const val RUN_LEASE_TABLE = "gateway_call_run_lease"
    const val META_TABLE = "gateway_call_meta"
    const val MAX_SESSION_GENERATION_KEY = "max_session_generation"
    const val QUARANTINED_KEY = "quarantined"
  }
}
