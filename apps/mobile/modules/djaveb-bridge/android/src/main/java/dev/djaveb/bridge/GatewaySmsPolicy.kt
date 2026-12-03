package dev.djaveb.bridge

internal data class GatewaySmsCommand(
  val jobId: String,
  val expiresAt: Long,
  val destination: String,
  val code: String,
)

internal data class GatewayPreflight(
  val isValid: Boolean,
  val failure: String?,
)

internal object GatewaySmsPolicy {
  private val jobIdPattern = Regex("^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")
  private val destinationPattern = Regex("^\\+213[567][0-9]{8}$")
  private val codePattern = Regex("^[0-9]{6}$")

  fun isValidJobId(jobId: String): Boolean = jobIdPattern.matches(jobId)

  fun isValidCommand(command: GatewaySmsCommand, now: Long): Boolean =
    isValidJobId(command.jobId) &&
      command.expiresAt > now &&
      command.expiresAt <= now + 5 * 60_000L &&
      destinationPattern.matches(command.destination) &&
      codePattern.matches(command.code)

  fun preflight(
    command: GatewaySmsCommand,
    now: Long,
    hasSmsPermission: Boolean,
    hasPhoneStatePermission: Boolean,
    isSmsCapable: Boolean,
    selectedSlotIndex: Int,
    resolvedSlotIndex: Int?,
    isDjezzyCarrier: Boolean,
    resolvedSubscriptionId: Int?,
    managerSubscriptionId: Int?,
  ): GatewayPreflight {
    val failure = when {
      !isValidCommand(command, now) -> "invalid_or_expired"
      !hasSmsPermission -> "sms_permission_denied"
      !hasPhoneStatePermission -> "phone_state_permission_denied"
      !isSmsCapable -> "sms_unavailable"
      selectedSlotIndex != 0 -> "sim_slot_not_selected"
      resolvedSlotIndex != 0 || !isDjezzyCarrier || resolvedSubscriptionId == null || resolvedSubscriptionId < 0 -> "sim_slot_unavailable"
      managerSubscriptionId != resolvedSubscriptionId -> "sms_subscription_mismatch"
      else -> null
    }
    return GatewayPreflight(failure == null, failure)
  }

  fun callbackReceipt(resultCode: Int, resultOk: Int): String = if (resultCode == resultOk) "sent" else "failed"

  fun shouldRetryReceipt(existingReceipt: String?): Boolean =
    existingReceipt == "sent" || existingReceipt == "failed" || existingReceipt == "ambiguous"

  fun recoveredReceipt(state: String): String? = when (state) {
    "claimed" -> "failed"
    "submitted" -> "ambiguous"
    else -> null
  }
}
