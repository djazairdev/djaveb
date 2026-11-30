package dev.djaveb.bridge

internal enum class ShizukuUserServiceIdentity {
  SHELL,
  REJECTED,
}

internal object ShizukuUserServiceIdentityPolicy {
  const val SHELL_UID = 2000

  fun inspect(uid: Int) = if (uid == SHELL_UID) {
    ShizukuUserServiceIdentity.SHELL
  } else {
    ShizukuUserServiceIdentity.REJECTED
  }
}
