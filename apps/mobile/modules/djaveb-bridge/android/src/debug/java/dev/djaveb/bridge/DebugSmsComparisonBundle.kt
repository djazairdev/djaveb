package dev.djaveb.bridge

import android.os.Build
import android.os.Bundle

internal fun DebugSmsProcessProbe.toComparisonBundle(): Bundle = Bundle().apply {
  val readiness = DebugSmsComparisonProbe.appReadiness(this@toComparisonBundle)
  putInt("probe.uid", uid)
  putString("probe.appReadiness", readiness.name.lowercase())
  putBoolean("probe.appReady", readiness == DebugAppReadiness.READY)
  if (readiness == DebugAppReadiness.READY) {
    activeSlotZeroDjezzySubscriptionId?.let { putInt("probe.appSubscriptionId", it) }
  }
  putString("probe.phoneStatePermission", phoneStatePermission.name.lowercase())
  putString("probe.sendSmsPermission", sendSmsPermission.name.lowercase())
  putString("probe.subscriptionFeature", subscriptionFeature.name.lowercase())
  putString("probe.messagingFeature", messagingFeature.name.lowercase())
  putString("probe.activeListOutcome", activeListOutcome.name.lowercase())
  putString("probe.activeListExceptionClass", activeListExceptionClass.name.lowercase())
  putInt("probe.activeListCount", records.size)
  putString("probe.activeSlotZeroDjezzy", activeSlotZeroDjezzy.name.lowercase())
  activeSlotZeroDjezzySubscriptionId?.let { putInt("probe.activeSlotZeroDjezzySubId", it) }
  putString("probe.defaultSmsOutcome", defaultSmsOutcome.name.lowercase())
  putString("probe.defaultSmsExceptionClass", defaultSmsExceptionClass.name.lowercase())
  defaultSmsSubscriptionId?.let { putInt("probe.defaultSmsSubId", it) }
  putString("probe.telecomOutcome", telecomOutcome.name.lowercase())
  putString("probe.telecomExceptionClass", telecomExceptionClass.name.lowercase())
  putString("probe.telecomCallState", telecomCallState.name.lowercase())
  putString("probe.telephonyOutcome", telephonyOutcome.name.lowercase())
  putString("probe.telephonyExceptionClass", telephonyExceptionClass.name.lowercase())
  putString("probe.telephonyCallState", telephonyCallState.name.lowercase())
  putString("probe.slotZeroIdsOutcome", slotZeroIdsOutcome.name.lowercase())
  putString("probe.slotZeroIdsExceptionClass", slotZeroIdsExceptionClass.name.lowercase())
  slotZeroIdCount?.let { putInt("probe.slotZeroIdCount", it) }
  verifiedSlotZeroDjezzySubscriptionId?.let { putInt("probe.slotZeroVerifiedSubId", it) }
  putString("probe.slotZeroVerification", slotZeroVerification.name.lowercase())
  putStringArrayList(
    "probe.records",
    ArrayList(records.map { record ->
      "subId=${record.subscriptionId ?: "unknown"};slot=${record.slotIndex ?: "unknown"};" +
        "port=${record.portIndex ?: if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) "unknown" else "unsupported"};" +
        "portState=${record.portState.name.lowercase()};djezzy=${record.carrierMatch.name.lowercase()}"
    }),
  )
}
