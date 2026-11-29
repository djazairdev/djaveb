package dev.djaveb.bridge

internal object SystemBottomInsetContractTest {
  @JvmStatic
  fun main(args: Array<String>) {
    check(SystemBottomInset.bottomInsetPixels(35, 96, 88) == 96)
    check(SystemBottomInset.bottomInsetPixels(29, 96, 88) == 88)
    check(SystemBottomInset.bottomInsetPixels(35, -5, 88) == 0)
    check(SystemBottomInset.toDp(96, 2f) == 48.0)
    check(SystemBottomInset.toDp(72, 3f) == 24.0)
    check(SystemBottomInset.toDp(0, 2f) == 0.0)
    check(SystemBottomInset.toDp(-8, 2f) == 0.0)
    check(SystemBottomInset.toDp(null, 2f) == null)
    check(SystemBottomInset.toDp(96, 0f) == null)
  }
}
