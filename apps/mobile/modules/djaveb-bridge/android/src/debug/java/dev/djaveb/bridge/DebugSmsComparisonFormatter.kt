package dev.djaveb.bridge

import android.content.Context
import android.os.Bundle

internal object DebugSmsComparisonFormatter {
  fun format(context: Context, probe: Bundle): String {
    val lines = listOf(
      context.getString(
        R.string.debug_sms_comparison_identity,
        probe.getInt("probe.uid").toString(),
        enumValue(probe, "probe.phoneStatePermission", DebugProbePermission.entries),
        enumValue(probe, "probe.sendSmsPermission", DebugProbePermission.entries),
        enumValue(probe, "probe.subscriptionFeature", DebugProbeFeature.entries),
        enumValue(probe, "probe.messagingFeature", DebugProbeFeature.entries),
      ),
      context.getString(
        R.string.debug_sms_comparison_app_readiness,
        enumValue(probe, "probe.appReadiness", DebugAppReadiness.entries),
        numericValue(probe, "probe.appSubscriptionId"),
      ),
      context.getString(
        R.string.debug_sms_comparison_active_list,
        outcome(probe, "probe.activeListOutcome", "probe.activeListExceptionClass"),
        probe.getInt("probe.activeListCount").toString(),
        enumValue(probe, "probe.activeSlotZeroDjezzy", DebugProbeMatch.entries),
      ),
      context.getString(
        R.string.debug_sms_comparison_default_sms,
        outcome(probe, "probe.defaultSmsOutcome", "probe.defaultSmsExceptionClass"),
        numericValue(probe, "probe.defaultSmsSubId"),
      ),
      context.getString(
        R.string.debug_sms_comparison_calls,
        outcome(probe, "probe.telecomOutcome", "probe.telecomExceptionClass"),
        enumValue(probe, "probe.telecomCallState", DebugCallState.entries),
        outcome(probe, "probe.telephonyOutcome", "probe.telephonyExceptionClass"),
        enumValue(probe, "probe.telephonyCallState", DebugCallState.entries),
      ),
      context.getString(
        R.string.debug_sms_comparison_slot_zero,
        outcome(probe, "probe.slotZeroIdsOutcome", "probe.slotZeroIdsExceptionClass"),
        numericValue(probe, "probe.slotZeroIdCount"),
        enumValue(probe, "probe.slotZeroVerification", DebugProbeMatch.entries),
        numericValue(probe, "probe.slotZeroVerifiedSubId"),
      ),
    )
    val records = probe.getStringArrayList("probe.records").orEmpty().map { sanitizeRecord(context, it) }
    val serviceReadKey = DebugSmsTransportDiagnostic.SERVICE_READ_KEY
    val serviceRead = if (probe.containsKey(serviceReadKey)) {
      listOf(context.getString(
        R.string.debug_sms_comparison_service_read,
        DebugSmsTransportDiagnostic.knownServiceRead(probe.getString(serviceReadKey)),
      ))
    } else {
      emptyList()
    }
    return (lines + records + serviceRead).joinToString("\n")
  }

  private fun outcome(probe: Bundle, key: String, exceptionKey: String): String =
    "${enumValue(probe, key, DebugProbeOutcome.entries)}/${enumValue(probe, exceptionKey, DebugProbeExceptionClass.entries)}"

  private fun numericValue(probe: Bundle, key: String): String =
    if (probe.containsKey(key)) probe.getInt(key).takeIf { it >= 0 }?.toString() ?: "unknown" else "unknown"

  private fun sanitizeRecord(context: Context, value: String): String {
    val values = value.split(';').associate { field ->
      val separator = field.indexOf('=')
      if (separator <= 0) "" to "" else field.substring(0, separator) to field.substring(separator + 1)
    }
    return context.getString(
      R.string.debug_sms_comparison_record,
      safeNumber(values["subId"]),
      safeNumber(values["slot"]),
      safeNumber(values["port"], "unsupported"),
      values["djezzy"]?.takeIf { it in setOf("match", "no_match", "multiple", "unknown") } ?: "unknown",
    )
  }

  private fun safeNumber(value: String?, alternative: String = "unknown"): String =
    value?.takeIf { it == alternative || it.toIntOrNull() != null } ?: "unknown"

  private fun <T : Enum<T>> enumValue(probe: Bundle, key: String, values: List<T>): String =
    values.firstOrNull { it.name.equals(probe.getString(key), ignoreCase = true) }?.name?.lowercase() ?: "unknown"
}
