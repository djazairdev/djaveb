package dev.djaveb.bridge

import android.content.Context
import android.content.pm.ApplicationInfo
import android.util.Log

internal object GatewayDebugLog {
  private const val TAG = "DjavebGateway"

  fun isEnabled(context: Context): Boolean =
    context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0

  fun debug(isEnabled: Boolean, event: String) {
    if (isEnabled) Log.d(TAG, event)
  }

  fun socketFailure(isEnabled: Boolean, exception: Throwable, httpStatus: Int?) {
    if (!isEnabled) return
    val exceptionName = exception.javaClass.simpleName.ifEmpty { "UnknownError" }
    val status = httpStatus?.toString() ?: "none"
    Log.e(TAG, "socket_failure exception=$exceptionName http_status=$status")
  }

  fun socketClosed(isEnabled: Boolean, closeCode: Int) {
    if (isEnabled) Log.w(TAG, "socket_closed close_code=$closeCode")
  }

  fun reconnectScheduled(isEnabled: Boolean, attempt: Int, delayMs: Long) {
    if (isEnabled) Log.w(TAG, "reconnect_scheduled attempt=$attempt delay_ms=$delayMs")
  }
}
