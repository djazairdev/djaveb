package dev.djaveb.bridge

import android.telephony.TelephonyManager

internal object ShizukuPreflightState {
  const val NOT_CHECKABLE = "not_checkable"
  const val GRANTED = "granted"
  const val DENIED = "denied"
  const val AVAILABLE = "available"
  const val UNAVAILABLE = "unavailable"
  const val IDLE = "idle"
  const val IN_CALL = "in_call"

  fun permissionState(isGranted: Boolean?) = when (isGranted) {
    true -> GRANTED
    false -> DENIED
    null -> NOT_CHECKABLE
  }

  fun featureState(isAvailable: Boolean?) = when (isAvailable) {
    true -> AVAILABLE
    false -> UNAVAILABLE
    null -> NOT_CHECKABLE
  }

  fun callState(isInCall: Boolean?) = when (isInCall) {
    true -> IN_CALL
    false -> IDLE
    null -> NOT_CHECKABLE
  }

  fun telecomCallState(isInCall: Boolean, callState: Int) = when (callState) {
    TelephonyManager.CALL_STATE_IDLE -> if (isInCall) NOT_CHECKABLE else IDLE
    TelephonyManager.CALL_STATE_RINGING,
    TelephonyManager.CALL_STATE_OFFHOOK -> if (isInCall) IN_CALL else NOT_CHECKABLE
    else -> NOT_CHECKABLE
  }
}
