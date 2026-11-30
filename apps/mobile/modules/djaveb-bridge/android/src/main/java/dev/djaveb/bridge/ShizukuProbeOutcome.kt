package dev.djaveb.bridge

internal object ShizukuProbeOutcome {
  fun identityStatus(binderAlive: Boolean, permissionGranted: Boolean, uid: Int?): String = when {
    !binderAlive -> "service_died"
    !permissionGranted -> "access_revoked"
    uid == null -> "service_error"
    ShizukuUserServiceIdentityPolicy.inspect(uid) == ShizukuUserServiceIdentity.SHELL -> "verified"
    else -> "identity_rejected"
  }

  fun finalStatus(status: String, cleanupState: String) =
    if (status == "verified" && cleanupState != "confirmed") "cleanup_failed" else status
}
