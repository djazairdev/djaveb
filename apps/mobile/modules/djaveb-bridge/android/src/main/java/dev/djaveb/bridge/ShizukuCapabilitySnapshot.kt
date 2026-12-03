package dev.djaveb.bridge

import android.os.Bundle

internal data class ShizukuCapabilitySnapshot(
  val callPhonePermission: String,
  val answerPhoneCallsPermission: String,
  val callAudioInterceptionPermission: String,
  val captureAudioOutputPermission: String,
  val recordAudioPermission: String,
  val readPhoneStatePermission: String,
  val modifyPhoneStatePermission: String,
  val modifyAudioRoutingPermission: String,
  val telephonyCallingFeature: String,
  val telecomCallState: String,
) {
  fun toBridgeMap() = mapOf(
    "callPhonePermission" to callPhonePermission,
    "answerPhoneCallsPermission" to answerPhoneCallsPermission,
    "callAudioInterceptionPermission" to callAudioInterceptionPermission,
    "captureAudioOutputPermission" to captureAudioOutputPermission,
    "recordAudioPermission" to recordAudioPermission,
    "readPhoneStatePermission" to readPhoneStatePermission,
    "modifyPhoneStatePermission" to modifyPhoneStatePermission,
    "modifyAudioRoutingPermission" to modifyAudioRoutingPermission,
    "telephonyCallingFeature" to telephonyCallingFeature,
    "telecomCallState" to telecomCallState,
  )

  companion object {
    private val permissionStates = setOf(
      ShizukuPreflightState.GRANTED,
      ShizukuPreflightState.DENIED,
      ShizukuPreflightState.NOT_CHECKABLE,
    )
    private val featureStates = setOf(
      ShizukuPreflightState.AVAILABLE,
      ShizukuPreflightState.UNAVAILABLE,
      ShizukuPreflightState.NOT_CHECKABLE,
    )
    private val callStates = setOf(
      ShizukuPreflightState.IDLE,
      ShizukuPreflightState.IN_CALL,
      ShizukuPreflightState.NOT_CHECKABLE,
    )

    fun fromBundle(bundle: Bundle) = ShizukuCapabilitySnapshot(
      callPhonePermission = readState(bundle, "callPhonePermission", permissionStates),
      answerPhoneCallsPermission = readState(bundle, "answerPhoneCallsPermission", permissionStates),
      callAudioInterceptionPermission = readState(bundle, "callAudioInterceptionPermission", permissionStates),
      captureAudioOutputPermission = readState(bundle, "captureAudioOutputPermission", permissionStates),
      recordAudioPermission = readState(bundle, "recordAudioPermission", permissionStates),
      readPhoneStatePermission = readState(bundle, "readPhoneStatePermission", permissionStates),
      modifyPhoneStatePermission = readState(bundle, "modifyPhoneStatePermission", permissionStates),
      modifyAudioRoutingPermission = readState(bundle, "modifyAudioRoutingPermission", permissionStates),
      telephonyCallingFeature = readState(bundle, "telephonyCallingFeature", featureStates),
      telecomCallState = readState(bundle, "telecomCallState", callStates),
    )

    private fun readState(bundle: Bundle, key: String, allowedStates: Set<String>): String = try {
      bundle.getString(key)?.takeIf(allowedStates::contains) ?: ShizukuPreflightState.NOT_CHECKABLE
    } catch (_: RuntimeException) {
      ShizukuPreflightState.NOT_CHECKABLE
    }
  }
}
