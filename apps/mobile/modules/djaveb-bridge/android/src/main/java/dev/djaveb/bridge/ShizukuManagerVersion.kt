package dev.djaveb.bridge

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build

internal object ShizukuManagerVersion {
  fun read(context: Context): String? = try {
    val packageInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.packageManager.getPackageInfo(
        SHIZUKU_MANAGER_PACKAGE,
        PackageManager.PackageInfoFlags.of(0),
      )
    } else {
      @Suppress("DEPRECATION")
      context.packageManager.getPackageInfo(SHIZUKU_MANAGER_PACKAGE, 0)
    }
    packageInfo.versionName?.takeIf(String::isNotBlank)
  } catch (_: PackageManager.NameNotFoundException) {
    null
  } catch (_: RuntimeException) {
    null
  }
}
