package dev.djaveb.bridge

import android.app.Activity
import java.util.concurrent.Executor

internal object DebugSmsComparisonRunner {
  fun inspectAppProcess(activity: Activity, executor: Executor, onResult: (String) -> Unit) {
    executor.execute {
      val probe = runCatching { DebugSmsComparisonProbe.inspect(activity.applicationContext) }.getOrNull()
      val row = getRow(activity, probe)
      activity.runOnUiThread { onResult(row) }
    }
  }

  private fun getRow(activity: Activity, probe: android.os.Bundle?): String =
    activity.getString(R.string.debug_sms_comparison_app) + "\n" +
      (probe?.let { DebugSmsComparisonFormatter.format(activity, it) }
        ?: activity.getString(R.string.debug_sms_comparison_unavailable))
}
