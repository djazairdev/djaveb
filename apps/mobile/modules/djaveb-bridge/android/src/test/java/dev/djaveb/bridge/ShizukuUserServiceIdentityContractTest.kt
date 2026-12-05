package dev.djaveb.bridge

internal object ShizukuUserServiceIdentityContractTest {
  @JvmStatic
  fun main(args: Array<String>) {
    check(ShizukuUserServiceIdentityPolicy.inspect(2000) == ShizukuUserServiceIdentity.SHELL)
    check(ShizukuUserServiceIdentityPolicy.inspect(0) == ShizukuUserServiceIdentity.REJECTED)
    check(ShizukuUserServiceIdentityPolicy.inspect(1000) == ShizukuUserServiceIdentity.REJECTED)
    check(ShizukuUserServiceIdentityPolicy.inspect(10123) == ShizukuUserServiceIdentity.REJECTED)
    check(ShizukuProbeOutcome.identityStatus(true, true, 2000) == "verified")
    check(ShizukuProbeOutcome.identityStatus(true, true, 0) == "identity_rejected")
    check(ShizukuProbeOutcome.identityStatus(true, true, 1000) == "identity_rejected")
    check(ShizukuProbeOutcome.identityStatus(false, true, 2000) == "service_died")
    check(ShizukuProbeOutcome.identityStatus(true, false, 2000) == "access_revoked")
    check(ShizukuProbeOutcome.identityStatus(true, true, null) == "service_error")
    check(ShizukuProbeOutcome.finalStatus("verified", "confirmed") == "verified")
    check(ShizukuProbeOutcome.finalStatus("verified", "pending") == "cleanup_failed")
    check(ShizukuProbeOutcome.finalStatus("verified", "failed") == "cleanup_failed")
    check(ShizukuIdentityUserServiceArguments.PROCESS_NAME_SUFFIX == "djaveb_identity_probe")
    check(ShizukuPreflightState.permissionState(true) == ShizukuPreflightState.GRANTED)
    check(ShizukuPreflightState.permissionState(false) == ShizukuPreflightState.DENIED)
    check(ShizukuPreflightState.permissionState(null) == ShizukuPreflightState.NOT_CHECKABLE)
    check(ShizukuPreflightState.featureState(true) == ShizukuPreflightState.AVAILABLE)
    check(ShizukuPreflightState.featureState(false) == ShizukuPreflightState.UNAVAILABLE)
    check(ShizukuPreflightState.featureState(null) == ShizukuPreflightState.NOT_CHECKABLE)
    check(ShizukuPreflightState.callState(false) == ShizukuPreflightState.IDLE)
    check(ShizukuPreflightState.callState(true) == ShizukuPreflightState.IN_CALL)
    check(ShizukuPreflightState.callState(null) == ShizukuPreflightState.NOT_CHECKABLE)
    check(ShizukuPreflightState.telecomCallState(false, 0) == ShizukuPreflightState.IDLE)
    check(ShizukuPreflightState.telecomCallState(true, 1) == ShizukuPreflightState.IN_CALL)
    check(ShizukuPreflightState.telecomCallState(true, 2) == ShizukuPreflightState.IN_CALL)
    check(ShizukuPreflightState.telecomCallState(true, 0) == ShizukuPreflightState.NOT_CHECKABLE)
    check(ShizukuPreflightState.telecomCallState(false, 1) == ShizukuPreflightState.NOT_CHECKABLE)
    val noManager = ShizukuTelecomPreflight.managerUnavailable("com.android.shell", "com.android.shell")
    check(noManager.managerAccess == "unavailable")
    check(noManager.callState == "not_checkable")
    check(noManager.accountCount == null)
    val blockedAccounts = ShizukuTelecomPreflight.accountsNotReadable(
      "idle",
      ShizukuTelecomPreflight.OBSERVED,
      ShizukuTelecomPreflight.NO_FAILURE,
      ShizukuTelecomPreflight.PERMISSION_DENIED,
      "SecurityException",
      "com.android.shell",
      "com.android.shell",
    )
    check(blockedAccounts.managerAccess == "available")
    check(blockedAccounts.accountsState == "not_readable")
    check(blockedAccounts.accountCount == null)
    val matched = ShizukuTelecomPreflight.readable("idle", 2, ShizukuTelecomPreflight.MATCHED, "com.android.shell", "com.android.shell")
    check(matched.accountCount == 2)
    check(matched.selectedVoiceAccountMatch == "matched")
    val ambiguous = ShizukuTelecomPreflight.readable("idle", 2, ShizukuTelecomPreflight.AMBIGUOUS, "com.android.shell", "com.android.shell")
    check(ambiguous.selectedVoiceAccountMatch == "ambiguous")
    val unknownMatch = ShizukuTelecomPreflight.readable("idle", 1, ShizukuTelecomPreflight.NOT_CHECKABLE, "com.android.shell", "com.android.shell")
    check(unknownMatch.selectedVoiceAccountMatch == "not_checkable")
    val slotOne = ShizukuTelephonySubscription(slotIndex = 1, subscriptionId = 42)
    check(ShizukuTelecomPreflight.selectedAccountMatch(1, listOf(slotOne), listOf(42)) == "matched")
    check(ShizukuTelecomPreflight.selectedAccountMatch(1, listOf(slotOne), listOf(42, 43)) == "matched")
    check(ShizukuTelecomPreflight.selectedAccountMatch(1, listOf(slotOne), emptyList()) == "no_match")
    check(ShizukuTelecomPreflight.selectedAccountMatch(1, listOf(slotOne), listOf(42, 42)) == "ambiguous")
    check(ShizukuTelecomPreflight.selectedAccountMatch(1, listOf(slotOne), listOf(-1)) == "not_checkable")
    check(ShizukuTelecomPreflight.selectedAccountMatch(1, emptyList(), listOf(42)) == "selected_sim_unavailable")
    check(ShizukuTelecomPreflight.selectedAccountMatch(1, listOf(slotOne, slotOne), listOf(42)) == "not_checkable")
    check(ShizukuTelecomPreflight.selectedAccountMatch(-1, listOf(slotOne), listOf(42)) == "selected_sim_unavailable")
  }
}
