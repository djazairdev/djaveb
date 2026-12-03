package dev.djaveb.bridge

import android.content.Context
import android.os.Bundle

internal data class DebugSmsCombinedReadiness(
  val isReady: Boolean,
  val status: String,
  val appProbe: Bundle?,
  val shellProbe: Bundle?,
)

internal object DebugSmsReadinessCoordinator {
  fun check(
    context: Context,
    service: IDebugSmsUserService,
    sentIntent: android.app.PendingIntent,
  ): DebugSmsCombinedReadiness {
    val shellInspection = runCatching { service.inspect() }.getOrNull()
    val shellProbe = shellInspection?.getBundle("comparison")
    val appProbe = runCatching { DebugSmsComparisonProbe.inspect(context) }.getOrNull()
      ?: return DebugSmsCombinedReadiness(false, "app_probe_unavailable", null, shellProbe)
    if (!appProbe.getBoolean("probe.appReady")) {
      return DebugSmsCombinedReadiness(
        false,
        appProbe.getString("probe.appReadiness") ?: "app_not_ready",
        appProbe,
        shellProbe,
      )
    }
    val subscriptionId = appProbe.getInt("probe.appSubscriptionId", -1)
    if (!ShizukuSmsDiagnosticPolicy.isValidExplicitSubscriptionId(subscriptionId)) {
      return DebugSmsCombinedReadiness(false, "invalid_subscription_id", appProbe, shellProbe)
    }
    val prepare = runCatching { service.prepare(subscriptionId, sentIntent) }.getOrNull()
      ?: return DebugSmsCombinedReadiness(false, "shizuku_prepare_unavailable", appProbe, shellProbe)
    val serviceReadKey = DebugSmsTransportDiagnostic.SERVICE_READ_KEY
    shellProbe?.putString(serviceReadKey, prepare.getString(serviceReadKey))
    return DebugSmsCombinedReadiness(
      prepare.getBoolean("isReady") && prepare.getInt("subscriptionId", -1) == subscriptionId,
      prepare.getString("status") ?: "shizuku_not_ready",
      appProbe,
      shellProbe,
    )
  }
}
