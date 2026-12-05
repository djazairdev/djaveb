package dev.djaveb.bridge

internal data class ShizukuTelecomPreflight(
  val managerAccess: String,
  val callState: String,
  val callStateReason: String,
  val callStateException: String,
  val accountsState: String,
  val accountsQueryReason: String,
  val accountsQueryException: String,
  val accountCount: Int?,
  val selectedVoiceAccountMatch: String,
  val contextPackageName: String,
  val contextOpPackageName: String,
) {
  companion object {
    const val MATCHED = "matched"
    const val NO_MATCH = "no_match"
    const val AMBIGUOUS = "ambiguous"
    const val NOT_CHECKABLE = "not_checkable"
    const val SELECTED_SIM_UNAVAILABLE = "selected_sim_unavailable"
    const val OBSERVED = "observed"
    const val PERMISSION_DENIED = "permission_denied"
    const val UNSUPPORTED = "unsupported"
    const val QUERY_FAILED = "query_failed"
    const val NO_FAILURE = "none"
    private const val MANAGER_AVAILABLE = "available"
    private const val MANAGER_UNAVAILABLE = "unavailable"
    private const val ACCOUNTS_AVAILABLE = "available"
    private const val ACCOUNTS_EMPTY = "empty"
    private const val ACCOUNTS_NOT_READABLE = "not_readable"

    fun selectedAccountMatch(
      selectedSimSlot: Int,
      activeSubscriptions: List<ShizukuTelephonySubscription>,
      accountSubscriptionIds: List<Int>,
    ): String {
      if (selectedSimSlot < 0) return SELECTED_SIM_UNAVAILABLE
      val selectedSubscriptions = activeSubscriptions.filter { subscription ->
        subscription.slotIndex == selectedSimSlot
      }
      if (selectedSubscriptions.isEmpty()) return SELECTED_SIM_UNAVAILABLE
      if (selectedSubscriptions.size != 1) return NOT_CHECKABLE
      if (accountSubscriptionIds.any { subscriptionId -> subscriptionId < 0 }) return NOT_CHECKABLE
      val selectedSubscriptionId = selectedSubscriptions.single().subscriptionId
      return when (accountSubscriptionIds.count { subscriptionId -> subscriptionId == selectedSubscriptionId }) {
        0 -> NO_MATCH
        1 -> MATCHED
        else -> AMBIGUOUS
      }
    }

    fun notCheckable(contextPackageName: String, contextOpPackageName: String) = ShizukuTelecomPreflight(
      NOT_CHECKABLE,
      NOT_CHECKABLE,
      NOT_CHECKABLE,
      "none",
      NOT_CHECKABLE,
      NOT_CHECKABLE,
      "none",
      null,
      NOT_CHECKABLE,
      contextPackageName,
      contextOpPackageName,
    )

    fun managerUnavailable(contextPackageName: String, contextOpPackageName: String) = ShizukuTelecomPreflight(
      MANAGER_UNAVAILABLE,
      NOT_CHECKABLE,
      "manager_unavailable",
      "none",
      NOT_CHECKABLE,
      "manager_unavailable",
      "none",
      null,
      NOT_CHECKABLE,
      contextPackageName,
      contextOpPackageName,
    )

    fun managerQueryFailed(contextPackageName: String, contextOpPackageName: String, exception: String) = ShizukuTelecomPreflight(
      NOT_CHECKABLE,
      NOT_CHECKABLE,
      QUERY_FAILED,
      exception,
      NOT_CHECKABLE,
      QUERY_FAILED,
      "none",
      null,
      NOT_CHECKABLE,
      contextPackageName,
      contextOpPackageName,
    )

    fun accountsQueryFailed(
      callState: String,
      callStateReason: String,
      callStateException: String,
      failureReason: String,
      failureException: String,
      contextPackageName: String,
      contextOpPackageName: String,
    ) = ShizukuTelecomPreflight(
      MANAGER_AVAILABLE,
      callState,
      callStateReason,
      callStateException,
      NOT_CHECKABLE,
      failureReason,
      failureException,
      null,
      NOT_CHECKABLE,
      contextPackageName,
      contextOpPackageName,
    )

    fun accountsNotReadable(
      callState: String,
      callStateReason: String,
      callStateException: String,
      failureReason: String,
      failureException: String,
      contextPackageName: String,
      contextOpPackageName: String,
    ) = ShizukuTelecomPreflight(
      MANAGER_AVAILABLE,
      callState,
      callStateReason,
      callStateException,
      ACCOUNTS_NOT_READABLE,
      failureReason,
      failureException,
      null,
      NOT_CHECKABLE,
      contextPackageName,
      contextOpPackageName,
    )

    fun readable(
      callState: String,
      accountCount: Int,
      match: String,
      contextPackageName: String,
      contextOpPackageName: String,
    ) = ShizukuTelecomPreflight(
      MANAGER_AVAILABLE,
      callState,
      OBSERVED,
      "none",
      if (accountCount == 0) ACCOUNTS_EMPTY else ACCOUNTS_AVAILABLE,
      NO_FAILURE,
      "none",
      accountCount,
      match,
      contextPackageName,
      contextOpPackageName,
    )
  }
}

internal data class ShizukuTelephonySubscription(
  val slotIndex: Int,
  val subscriptionId: Int,
)
