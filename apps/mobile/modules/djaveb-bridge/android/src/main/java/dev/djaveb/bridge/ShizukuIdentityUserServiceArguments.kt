package dev.djaveb.bridge

import android.content.ComponentName
import rikka.shizuku.Shizuku

internal object ShizukuIdentityUserServiceArguments {
  const val PROCESS_NAME_SUFFIX = "djaveb_identity_probe"

  fun create(componentName: ComponentName) = Shizuku.UserServiceArgs(componentName)
    .tag("djaveb_shizuku_identity_probe")
    .version(1)
    .processNameSuffix(PROCESS_NAME_SUFFIX)
    .daemon(false)
}
