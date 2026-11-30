package dev.djaveb.bridge

internal object SystemBottomInset {
  fun bottomInsetPixels(apiLevel: Int, navigationBarInsetPixels: Int, legacyInsetPixels: Int): Int =
    (if (apiLevel >= 30) navigationBarInsetPixels else legacyInsetPixels).coerceAtLeast(0)

  fun toDp(bottomInsetPixels: Int?, density: Float): Double? {
    if (bottomInsetPixels == null || !density.isFinite() || density <= 0f) return null
    if (bottomInsetPixels <= 0) return 0.0
    return bottomInsetPixels / density.toDouble()
  }
}
