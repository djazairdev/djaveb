package dev.djaveb.bridge

internal object GatewaySmsPolicyContractTest {
  private const val NOW = 1_800_000_000_000L

  @JvmStatic
  fun main(args: Array<String>) {
    run()
  }

  fun run() {
    validatesTheScopedSmsCommand()
    rejectsExpiredAndMalformedCommands()
    requiresTheVerifiedDjezzySubscriptionAndPermissions()
    mapsOnlyTheSentCallbackToDeliverySuccess()
    duplicatesRetryReceiptsWithoutResubmittingSms()
  }

  private fun validatesTheScopedSmsCommand() {
    check(GatewaySmsPolicy.isValidCommand(validCommand(), NOW))
    val preflight = readyPreflight()
    check(preflight.isValid)
    check(preflight.failure == null)
  }

  private fun rejectsExpiredAndMalformedCommands() {
    check(!GatewaySmsPolicy.isValidCommand(validCommand().copy(expiresAt = NOW), NOW))
    check(!GatewaySmsPolicy.isValidCommand(validCommand().copy(expiresAt = NOW + 300_001), NOW))
    check(!GatewaySmsPolicy.isValidCommand(validCommand().copy(destination = "+33123456789"), NOW))
    check(!GatewaySmsPolicy.isValidCommand(validCommand().copy(destination = "+21355512345"), NOW))
    check(!GatewaySmsPolicy.isValidCommand(validCommand().copy(code = "１２３４５６"), NOW))
    check(!GatewaySmsPolicy.isValidCommand(validCommand().copy(code = "12345a"), NOW))
  }

  private fun requiresTheVerifiedDjezzySubscriptionAndPermissions() {
    check(readyPreflight(hasSmsPermission = false).failure == "sms_permission_denied")
    check(readyPreflight(hasPhoneStatePermission = false).failure == "phone_state_permission_denied")
    check(readyPreflight(isSmsCapable = false).failure == "sms_unavailable")
    check(readyPreflight(selectedSlotIndex = 1).failure == "sim_slot_not_selected")
    check(readyPreflight(resolvedSlotIndex = 1).failure == "sim_slot_unavailable")
    check(readyPreflight(isDjezzyCarrier = false).failure == "sim_slot_unavailable")
    check(readyPreflight(managerSubscriptionId = 8).failure == "sms_subscription_mismatch")
  }

  private fun mapsOnlyTheSentCallbackToDeliverySuccess() {
    check(GatewaySmsPolicy.callbackReceipt(-1, -1) == "sent")
    check(GatewaySmsPolicy.callbackReceipt(0, -1) == "failed")
    check(GatewaySmsPolicy.recoveredReceipt("claimed") == "failed")
    check(GatewaySmsPolicy.recoveredReceipt("submitted") == "ambiguous")
    check(GatewaySmsPolicy.recoveredReceipt("sent") == null)
  }

  private fun duplicatesRetryReceiptsWithoutResubmittingSms() {
    check(!GatewaySmsPolicy.shouldRetryReceipt(null))
    check(GatewaySmsPolicy.shouldRetryReceipt("sent"))
    check(GatewaySmsPolicy.shouldRetryReceipt("ambiguous"))
    check(GatewaySmsPolicy.shouldRetryReceipt("failed"))
  }

  private fun readyPreflight(
    hasSmsPermission: Boolean = true,
    hasPhoneStatePermission: Boolean = true,
    isSmsCapable: Boolean = true,
    selectedSlotIndex: Int = 0,
    resolvedSlotIndex: Int? = 0,
    isDjezzyCarrier: Boolean = true,
    resolvedSubscriptionId: Int? = 7,
    managerSubscriptionId: Int? = 7,
  ): GatewayPreflight = GatewaySmsPolicy.preflight(
    command = validCommand(),
    now = NOW,
    hasSmsPermission = hasSmsPermission,
    hasPhoneStatePermission = hasPhoneStatePermission,
    isSmsCapable = isSmsCapable,
    selectedSlotIndex = selectedSlotIndex,
    resolvedSlotIndex = resolvedSlotIndex,
    isDjezzyCarrier = isDjezzyCarrier,
    resolvedSubscriptionId = resolvedSubscriptionId,
    managerSubscriptionId = managerSubscriptionId,
  )

  private fun validCommand(): GatewaySmsCommand = GatewaySmsCommand(
    jobId = "sms_00000000-0000-4000-8000-000000000001",
    expiresAt = NOW + 300_000,
    destination = "+213555123456",
    code = "123456",
  )
}
