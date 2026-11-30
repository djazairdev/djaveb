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
  }
}
