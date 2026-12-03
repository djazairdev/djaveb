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
  }
}
