package dev.djaveb.bridge

internal enum class DebugProbeOutcome {
  AVAILABLE,
  EMPTY,
  NULL_RESULT,
  UNAVAILABLE,
  PERMISSION_DENIED,
  ERROR,
}

internal enum class DebugProbeExceptionClass {
  NONE,
  SECURITY,
  UNSUPPORTED,
  INVALID_ARGUMENT,
  ILLEGAL_STATE,
  OTHER,
}

internal enum class DebugProbePermission {
  GRANTED,
  DENIED,
  ERROR,
}

internal enum class DebugProbeFeature {
  PRESENT,
  ABSENT,
  ERROR,
}

internal enum class DebugProbeMatch {
  MATCH,
  NO_MATCH,
  MULTIPLE,
  UNKNOWN,
}

internal data class DebugProbeRecord(
  val subscriptionId: Int?,
  val slotIndex: Int?,
  val portIndex: Int?,
  val portState: DebugPortState,
  val carrierMatch: DebugProbeMatch,
)

internal enum class DebugAppReadiness {
  READY,
  PHONE_PERMISSION_DENIED,
  ACTIVE_LIST_UNAVAILABLE,
  ACTIVE_SIM_UNVERIFIED,
  DIRECT_SLOT_UNVERIFIED,
  SUBSCRIPTION_ID_MISMATCH,
  CALL_STATE_NOT_IDLE,
}

internal data class DebugSmsAppEvidence(
  val hasPhoneStatePermission: Boolean,
  val activeListOutcome: DebugProbeOutcome,
  val activeSlotZeroDjezzy: DebugProbeMatch,
  val activeSubscriptionId: Int?,
  val directSlotOutcome: DebugProbeOutcome,
  val directSlotVerification: DebugProbeMatch,
  val directSlotSubscriptionId: Int?,
  val telecomCallState: DebugCallState,
  val telephonyCallState: DebugCallState,
)

internal data class DebugSmsProcessProbe(
  val uid: Int,
  val phoneStatePermission: DebugProbePermission,
  val sendSmsPermission: DebugProbePermission,
  val subscriptionFeature: DebugProbeFeature,
  val messagingFeature: DebugProbeFeature,
  val activeListOutcome: DebugProbeOutcome,
  val activeListExceptionClass: DebugProbeExceptionClass,
  val records: List<DebugProbeRecord>,
  val activeSlotZeroDjezzy: DebugProbeMatch,
  val activeSlotZeroDjezzySubscriptionId: Int?,
  val defaultSmsOutcome: DebugProbeOutcome,
  val defaultSmsExceptionClass: DebugProbeExceptionClass,
  val defaultSmsSubscriptionId: Int?,
  val telecomOutcome: DebugProbeOutcome,
  val telecomExceptionClass: DebugProbeExceptionClass,
  val telecomCallState: DebugCallState,
  val telephonyOutcome: DebugProbeOutcome,
  val telephonyExceptionClass: DebugProbeExceptionClass,
  val telephonyCallState: DebugCallState,
  val slotZeroIdsOutcome: DebugProbeOutcome,
  val slotZeroIdsExceptionClass: DebugProbeExceptionClass,
  val slotZeroIdCount: Int?,
  val verifiedSlotZeroDjezzySubscriptionId: Int?,
  val slotZeroVerification: DebugProbeMatch,
)
