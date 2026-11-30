package dev.djaveb.bridge

internal class PhonePermissionServiceUnavailableException : IllegalStateException()

internal object PhonePermissionRequestDispatcher {
  fun dispatch(
    isServiceAvailable: Boolean,
    requestPermission: () -> Unit,
    recordRequestHistory: () -> Unit,
  ) {
    if (!isServiceAvailable) throw PhonePermissionServiceUnavailableException()
    requestPermission()
    recordRequestHistory()
  }
}
