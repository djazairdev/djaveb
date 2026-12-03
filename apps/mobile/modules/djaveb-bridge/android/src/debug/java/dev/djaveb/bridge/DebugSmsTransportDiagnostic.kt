package dev.djaveb.bridge

internal object DebugSmsTransportDiagnostic {
  const val SERVICE_READ_KEY = "probe.smsServiceRead"
  const val SUBMISSION_DETAIL_KEY = "submission_detail"
  const val BINDER_FAILURE = "binder_failure"
  const val SMS_SERVICE_LOOKUP_NULL = "sms_service_lookup_null"

  private val errorCategories = setOf(
    SMS_SERVICE_LOOKUP_NULL,
    "security_exception",
    "unsupported_operation",
    "null_pointer",
    "illegal_state",
    "invalid_argument",
    "runtime_error",
  )

  fun serviceRead(readCapacity: () -> Int): String = try {
    if (readCapacity() > 0) "capacity_reported" else "zero_or_unavailable"
  } catch (exception: RuntimeException) {
    exceptionCategory(exception)
  }

  fun isServiceLookupBroken(readResult: String): Boolean = readResult == SMS_SERVICE_LOOKUP_NULL

  fun knownServiceRead(value: String?): String =
    value?.takeIf { it in errorCategories || it == "capacity_reported" || it == "zero_or_unavailable" } ?: "unknown"

  fun submissionDetail(value: String): String? = when {
    value == BINDER_FAILURE -> value
    value.startsWith("submit_") && value.removePrefix("submit_") in errorCategories -> value
    else -> null
  }

  fun exceptionCategory(exception: RuntimeException): String = when (exception) {
    is SecurityException -> "security_exception"
    is UnsupportedOperationException -> "unsupported_operation"
    is NullPointerException -> if (exception.stackTrace.any(::isSmsLookupFrame)) SMS_SERVICE_LOOKUP_NULL else "null_pointer"
    is IllegalStateException -> "illegal_state"
    is IllegalArgumentException -> "invalid_argument"
    else -> "runtime_error"
  }

  private fun isSmsLookupFrame(frame: StackTraceElement): Boolean =
    (frame.className == "android.telephony.TelephonyManager" && frame.methodName == "getSmsService") ||
      (frame.className == "android.telephony.SmsManager" &&
        frame.methodName in setOf("getISmsService", "getISmsServiceOrThrow"))
}
