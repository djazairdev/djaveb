package dev.djaveb.bridge

import android.content.Context
import android.content.SharedPreferences
import android.app.PendingIntent
import java.util.concurrent.Executor

internal enum class DebugSmsSubmissionState {
  SUBMITTED,
  BLOCKED,
  ATTEMPT_USED,
  FAILED,
  AMBIGUOUS,
}

internal object DebugSmsOneShotSender {
  private val reservationLock = Any()

  fun submit(
    context: Context,
    executor: Executor,
    service: IDebugSmsUserService,
    recipient: String,
    sentIntent: PendingIntent,
    onResult: (DebugSmsSubmissionState) -> Unit,
  ) {
    executor.execute {
      val result = submitOnce(context, service, recipient, sentIntent)
      (context as? android.app.Activity)?.runOnUiThread { onResult(result) }
    }
  }

  private fun submitOnce(
    context: Context,
    service: IDebugSmsUserService,
    recipient: String,
    sentIntent: PendingIntent,
  ): DebugSmsSubmissionState {
    val appProbe = runCatching { DebugSmsComparisonProbe.inspect(context) }.getOrNull()
      ?: return DebugSmsSubmissionState.BLOCKED
    if (!appProbe.getBoolean("probe.appReady")) return DebugSmsSubmissionState.BLOCKED
    val subscriptionId = appProbe.getInt("probe.appSubscriptionId", -1)
    if (!ShizukuSmsDiagnosticPolicy.isValidExplicitSubscriptionId(subscriptionId)) {
      return DebugSmsSubmissionState.BLOCKED
    }
    val shellReadiness = runCatching { service.prepare(subscriptionId, sentIntent) }.getOrNull()
      ?: return DebugSmsSubmissionState.BLOCKED
    if (!shellReadiness.getBoolean("isReady") || shellReadiness.getInt("subscriptionId", -1) != subscriptionId) {
      return DebugSmsSubmissionState.BLOCKED
    }
    val finalAppProbe = runCatching { DebugSmsComparisonProbe.inspect(context) }.getOrNull()
      ?: return DebugSmsSubmissionState.BLOCKED
    if (!finalAppProbe.getBoolean("probe.appReady") ||
      finalAppProbe.getInt("probe.appSubscriptionId", -1) != subscriptionId
    ) {
      return DebugSmsSubmissionState.BLOCKED
    }
    val preferences = context.getSharedPreferences(DebugSmsSentResultReceiver.PREFERENCES_NAME, Context.MODE_PRIVATE)
    if (!reserve(preferences)) return DebugSmsSubmissionState.ATTEMPT_USED
    val response = runCatching { service.sendOneSms(recipient, subscriptionId, sentIntent) }
      .getOrDefault(DebugSmsTransportDiagnostic.BINDER_FAILURE)
    return recordSubmission(preferences, response)
  }

  fun recordSubmission(preferences: SharedPreferences, response: String): DebugSmsSubmissionState {
    return when (ShizukuSmsDiagnosticPolicy.submissionStatus(response)) {
      "submitted" -> DebugSmsSubmissionState.SUBMITTED
      "failed" -> {
        saveStatus(preferences, "failed", response)
        DebugSmsSubmissionState.FAILED
      }
      else -> {
        saveStatus(preferences, "ambiguous", response)
        DebugSmsSubmissionState.AMBIGUOUS
      }
    }
  }

  fun reserve(preferences: SharedPreferences): Boolean = synchronized(reservationLock) {
    if (preferences.getBoolean(DebugSmsSentResultReceiver.ATTEMPTED_KEY, false)) return@synchronized false
    preferences.edit()
      .putBoolean(DebugSmsSentResultReceiver.ATTEMPTED_KEY, true)
      .putString(DebugSmsSentResultReceiver.STATUS_KEY, "sending")
      .commit()
  }

  private fun saveStatus(preferences: SharedPreferences, status: String, response: String) = synchronized(reservationLock) {
    val edit = preferences.edit().putString(
      DebugSmsTransportDiagnostic.SUBMISSION_DETAIL_KEY,
      DebugSmsTransportDiagnostic.submissionDetail(response),
    )
    if (preferences.getString(DebugSmsSentResultReceiver.STATUS_KEY, null) == "sending") {
      edit.putString(DebugSmsSentResultReceiver.STATUS_KEY, status)
    }
    edit.commit()
  }

  fun recordSentCallback(preferences: SharedPreferences, status: String, resultCode: Int) {
    synchronized(reservationLock) {
      if (!preferences.getBoolean(DebugSmsSentResultReceiver.ATTEMPTED_KEY, false)) return
      preferences.edit()
        .putString(DebugSmsSentResultReceiver.STATUS_KEY, status)
        .putInt(DebugSmsSentResultReceiver.RESULT_CODE_KEY, resultCode)
        .commit()
    }
  }

  fun markMissingCallback(preferences: SharedPreferences) = synchronized(reservationLock) {
    if (preferences.getString(DebugSmsSentResultReceiver.STATUS_KEY, null) == "sending") {
      preferences.edit().putString(DebugSmsSentResultReceiver.STATUS_KEY, "ambiguous").commit()
    }
  }
}
