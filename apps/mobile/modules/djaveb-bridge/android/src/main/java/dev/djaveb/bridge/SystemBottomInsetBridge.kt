package dev.djaveb.bridge

import android.app.Activity
import android.os.Build
import android.view.WindowInsets
import expo.modules.kotlin.Promise

internal object SystemBottomInsetBridge {
  fun read(activity: Activity?, promise: Promise) {
    if (activity == null) {
      promise.resolve(null)
      return
    }
    activity.runOnUiThread {
      val windowInsets = activity.window?.decorView?.rootWindowInsets
      if (windowInsets == null) {
        promise.resolve(null)
        return@runOnUiThread
      }
      val navigationBarInsetPixels = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        windowInsets.getInsets(WindowInsets.Type.navigationBars()).bottom
      } else {
        0
      }
      @Suppress("DEPRECATION")
      val legacyInsetPixels = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) windowInsets.systemWindowInsetBottom else 0
      val density = activity.resources.displayMetrics.density
      val bottomInsetPixels = SystemBottomInset.bottomInsetPixels(
        Build.VERSION.SDK_INT,
        navigationBarInsetPixels,
        legacyInsetPixels,
      )
      promise.resolve(SystemBottomInset.toDp(bottomInsetPixels, density))
    }
  }
}
