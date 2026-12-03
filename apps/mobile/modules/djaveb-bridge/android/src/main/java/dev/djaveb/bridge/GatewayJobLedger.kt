package dev.djaveb.bridge

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

internal data class GatewayReceipt(val jobId: String, val result: String)

internal sealed interface GatewayClaimResult {
  data object Claimed : GatewayClaimResult
  data class Duplicate(val state: String, val result: String?) : GatewayClaimResult
}

internal class GatewayJobLedger(
  context: Context,
  databaseName: String = DATABASE_NAME,
) : SQLiteOpenHelper(context, databaseName, null, DATABASE_VERSION) {
  override fun onCreate(database: SQLiteDatabase) {
    database.execSQL(
      "CREATE TABLE gateway_job (job_id TEXT PRIMARY KEY NOT NULL, state TEXT NOT NULL, receipt_result TEXT, receipt_acked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, submitted_at INTEGER)",
    )
  }

  override fun onUpgrade(database: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
    if (oldVersion != newVersion) throw IllegalStateException("Unsupported gateway ledger version.")
  }

  fun claim(jobId: String, now: Long): GatewayClaimResult {
    val values = ContentValues().apply {
      put("job_id", jobId)
      put("state", CLAIMED)
      put("created_at", now)
    }
    val database = writableDatabase
    val inserted = database.insertWithOnConflict(TABLE_NAME, null, values, SQLiteDatabase.CONFLICT_IGNORE)
    if (inserted != -1L) return GatewayClaimResult.Claimed
    database.query(TABLE_NAME, arrayOf("state", "receipt_result"), "job_id = ?", arrayOf(jobId), null, null, null)
      .use { cursor ->
        if (!cursor.moveToFirst()) return GatewayClaimResult.Duplicate(AMBIGUOUS, AMBIGUOUS)
        val resultIndex = cursor.getColumnIndexOrThrow("receipt_result")
        return GatewayClaimResult.Duplicate(cursor.getString(cursor.getColumnIndexOrThrow("state")),
          if (cursor.isNull(resultIndex)) null else cursor.getString(resultIndex))
      }
  }

  fun markSubmitted(jobId: String): Boolean {
    val values = ContentValues().apply {
      put("state", SUBMITTED)
      put("submitted_at", System.currentTimeMillis())
    }
    return writableDatabase.update(TABLE_NAME, values, "job_id = ? AND state = ?", arrayOf(jobId, CLAIMED)) == 1
  }

  fun recordCallback(jobId: String, result: String): Boolean {
    require(result == "sent" || result == "failed")
    val values = ContentValues().apply {
      put("state", result)
      put("receipt_result", result)
      put("receipt_acked", 0)
    }
    return writableDatabase.update(TABLE_NAME, values, "job_id = ? AND state IN (?, ?)", arrayOf(jobId, SUBMITTED, AMBIGUOUS)) == 1
  }

  fun finish(jobId: String, result: String): Boolean {
    require(result in RECEIPT_RESULTS)
    val values = ContentValues().apply {
      put("state", result)
      put("receipt_result", result)
      put("receipt_acked", 0)
    }
    return writableDatabase.update(TABLE_NAME, values, "job_id = ? AND state IN (?, ?)", arrayOf(jobId, CLAIMED, SUBMITTED)) == 1
  }

  fun acknowledge(jobId: String) {
    writableDatabase.execSQL(
      "UPDATE $TABLE_NAME SET receipt_acked = 1 WHERE job_id = ? AND receipt_result IS NOT NULL",
      arrayOf(jobId),
    )
  }

  fun requeueReceipt(jobId: String) {
    writableDatabase.execSQL(
      "UPDATE $TABLE_NAME SET receipt_acked = 0 WHERE job_id = ? AND receipt_result IS NOT NULL",
      arrayOf(jobId),
    )
  }

  fun pendingReceipts(): List<GatewayReceipt> {
    val receipts = mutableListOf<GatewayReceipt>()
    readableDatabase.query(
      TABLE_NAME,
      arrayOf("job_id", "receipt_result"),
      "receipt_result IS NOT NULL AND receipt_acked = 0",
      null,
      null,
      null,
      "created_at ASC",
    ).use { cursor ->
      while (cursor.moveToNext()) {
        receipts.add(GatewayReceipt(cursor.getString(0), cursor.getString(1)))
      }
    }
    return receipts
  }

  fun recoverUnfinished(now: Long): List<GatewayReceipt> {
    val unfinished = mutableListOf<Triple<String, String, Long?>>()
    readableDatabase.query(TABLE_NAME, arrayOf("job_id", "state", "submitted_at"), "state IN (?, ?)", arrayOf(CLAIMED, SUBMITTED), null, null, null)
      .use { cursor ->
        while (cursor.moveToNext()) {
          unfinished.add(Triple(cursor.getString(0), cursor.getString(1), if (cursor.isNull(2)) null else cursor.getLong(2)))
        }
      }
    unfinished.forEach { (jobId, state, submittedAt) ->
      val result = when {
        state == CLAIMED -> "failed"
        state == SUBMITTED && submittedAt != null && now - submittedAt >= CALLBACK_WAIT_MS -> "ambiguous"
        else -> null
      } ?: return@forEach
      finish(jobId, result)
    }
    return pendingReceipts()
  }

  override fun close() {
    super.close()
  }

  private companion object {
    const val DATABASE_NAME = "managed_gateway_jobs.db"
    const val DATABASE_VERSION = 1
    const val TABLE_NAME = "gateway_job"
    const val CLAIMED = "claimed"
    const val SUBMITTED = "submitted"
    const val AMBIGUOUS = "ambiguous"
    const val CALLBACK_WAIT_MS = 2 * 60_000L
    val RECEIPT_RESULTS = setOf("sent", "failed", AMBIGUOUS)
  }
}
