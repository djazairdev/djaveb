package dev.djaveb.bridge

internal object PhonePermissionRequestContractTest {
  @JvmStatic
  fun main(args: Array<String>) {
    verifySuccessfulDispatchRecordsHistoryAfterRequest()
    verifyMissingServiceDoesNotRecordHistory()
    verifyFailedDispatchDoesNotRecordHistory()
  }

  private fun verifySuccessfulDispatchRecordsHistoryAfterRequest() {
    val events = mutableListOf<String>()
    PhonePermissionRequestDispatcher.dispatch(
      isServiceAvailable = true,
      requestPermission = { events.add("dispatched") },
      recordRequestHistory = { events.add("recorded") },
    )
    check(events == listOf("dispatched", "recorded"))
  }

  private fun verifyMissingServiceDoesNotRecordHistory() {
    var recorded = false
    val exception = runCatching {
      PhonePermissionRequestDispatcher.dispatch(
        isServiceAvailable = false,
        requestPermission = { error("A missing service cannot dispatch") },
        recordRequestHistory = { recorded = true },
      )
    }.exceptionOrNull()
    check(exception is PhonePermissionServiceUnavailableException)
    check(!recorded)
  }

  private fun verifyFailedDispatchDoesNotRecordHistory() {
    var recorded = false
    val exception = runCatching {
      PhonePermissionRequestDispatcher.dispatch(
        isServiceAvailable = true,
        requestPermission = { error("The OS request failed to dispatch") },
        recordRequestHistory = { recorded = true },
      )
    }.exceptionOrNull()
    check(exception is IllegalStateException)
    check(!recorded)
  }
}
