package dev.djaveb.bridge

import android.os.Bundle
import android.os.Build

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
  val telecomManagerAccess: String,
  val telecomCallState: String,
  val telecomCallStateException: String,
  val callCapableAccountsState: String,
  val callCapableAccountsQueryException: String,
  val callCapableAccountCount: Int?,
  val selectedVoiceAccountMatch: String,
  val telecomContextPackage: String,
  val telecomContextOpPackage: String,
  val telecomBinderProbeState: String,
  val telecomBinderDescriptorState: String,
  val telecomBinderSignatureState: String,
  val telecomBinderCallState: String,
  val telecomBinderCallStateException: String,
  val telecomBinderAccountsState: String,
  val telecomBinderAccountsQueryException: String,
  val telecomBinderAccountCount: Int?,
  val telecomBinderSelectedVoiceAccountMatch: String,
  val telecomBinderAccountListMatch: String,
) {
  fun toBridgeMap() = buildMap {
    put("callPhonePermission", callPhonePermission)
    put("answerPhoneCallsPermission", answerPhoneCallsPermission)
    put("callAudioInterceptionPermission", callAudioInterceptionPermission)
    put("captureAudioOutputPermission", captureAudioOutputPermission)
    put("recordAudioPermission", recordAudioPermission)
    put("readPhoneStatePermission", readPhoneStatePermission)
    put("modifyPhoneStatePermission", modifyPhoneStatePermission)
    put("modifyAudioRoutingPermission", modifyAudioRoutingPermission)
    put("telephonyCallingFeature", telephonyCallingFeature)
    put("telecomManagerAccess", telecomManagerAccess)
    put("telecomCallState", telecomCallState)
    put("telecomCallStateException", telecomCallStateException)
    put("callCapableAccountsState", callCapableAccountsState)
    put("callCapableAccountsQueryException", callCapableAccountsQueryException)
    callCapableAccountCount?.let { count -> put("callCapableAccountCount", count) }
    put("selectedVoiceAccountMatch", selectedVoiceAccountMatch)
    put("telecomContextPackage", telecomContextPackage)
    put("telecomContextOpPackage", telecomContextOpPackage)
    put("telecomBinderProbeState", telecomBinderProbeState)
    put("telecomBinderDescriptorState", telecomBinderDescriptorState)
    put("telecomBinderSignatureState", telecomBinderSignatureState)
    put("telecomBinderCallState", telecomBinderCallState)
    put("telecomBinderCallStateException", telecomBinderCallStateException)
    put("telecomBinderAccountsState", telecomBinderAccountsState)
    put("telecomBinderAccountsQueryException", telecomBinderAccountsQueryException)
    telecomBinderAccountCount?.let { count -> put("telecomBinderAccountCount", count) }
    put("telecomBinderSelectedVoiceAccountMatch", telecomBinderSelectedVoiceAccountMatch)
    put("telecomBinderAccountListMatch", telecomBinderAccountListMatch)
  }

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
    private val telecomManagerStates = setOf("available", "unavailable", ShizukuPreflightState.NOT_CHECKABLE)
    private val accountStates = setOf("available", "empty", "not_readable", ShizukuPreflightState.NOT_CHECKABLE)
    private val binderProbeStates = setOf("available", "not_checkable", "unsupported", "debug_build_required", "identity_rejected", "service_unavailable", "descriptor_mismatch", "signature_unavailable", "query_failed")
    private val binderDescriptorStates = setOf("verified", "mismatch", ShizukuPreflightState.NOT_CHECKABLE)
    private val binderSignatureStates = setOf("verified", "unavailable", ShizukuPreflightState.NOT_CHECKABLE)
    private val accountListMatchStates = setOf("matched", "mismatch", ShizukuPreflightState.NOT_CHECKABLE)
    private val accountMatchStates = setOf(
      ShizukuTelecomPreflight.MATCHED,
      ShizukuTelecomPreflight.NO_MATCH,
      ShizukuTelecomPreflight.AMBIGUOUS,
      ShizukuTelecomPreflight.NOT_CHECKABLE,
      ShizukuTelecomPreflight.SELECTED_SIM_UNAVAILABLE,
    )

    fun fromBundle(bundle: Bundle, context: android.content.Context, selectedSimSlot: Int): ShizukuCapabilitySnapshot {
      val binderHandles = try {
        bundle.classLoader = android.telecom.PhoneAccountHandle::class.java.classLoader
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          bundle.getParcelableArrayList(
            ShizukuTelecomBinderPreflight.ACCOUNT_HANDLES_KEY,
            android.telecom.PhoneAccountHandle::class.java,
          )
        } else {
          @Suppress("DEPRECATION")
          bundle.getParcelableArrayList<android.telecom.PhoneAccountHandle>(ShizukuTelecomBinderPreflight.ACCOUNT_HANDLES_KEY)
        }
      } catch (_: RuntimeException) {
        null
      }
      val appTelecom = ShizukuAppTelecomPreflight.inspect(
        context,
        selectedSimSlot,
        binderHandles,
        readIdentifier(bundle, "telecomBinderAccountsQueryException"),
      )
      return ShizukuCapabilitySnapshot(
      callPhonePermission = readState(bundle, "callPhonePermission", permissionStates),
      answerPhoneCallsPermission = readState(bundle, "answerPhoneCallsPermission", permissionStates),
      callAudioInterceptionPermission = readState(bundle, "callAudioInterceptionPermission", permissionStates),
      captureAudioOutputPermission = readState(bundle, "captureAudioOutputPermission", permissionStates),
      recordAudioPermission = readState(bundle, "recordAudioPermission", permissionStates),
      readPhoneStatePermission = readState(bundle, "readPhoneStatePermission", permissionStates),
      modifyPhoneStatePermission = readState(bundle, "modifyPhoneStatePermission", permissionStates),
      modifyAudioRoutingPermission = readState(bundle, "modifyAudioRoutingPermission", permissionStates),
      telephonyCallingFeature = readState(bundle, "telephonyCallingFeature", featureStates),
      telecomManagerAccess = readState(bundle, "telecomManagerAccess", telecomManagerStates),
      telecomCallState = readState(bundle, "telecomCallState", callStates),
      callCapableAccountsState = readState(bundle, "callCapableAccountsState", accountStates),
      callCapableAccountCount = readCount(bundle, "callCapableAccountCount"),
      selectedVoiceAccountMatch = readState(bundle, "selectedVoiceAccountMatch", accountMatchStates),
      telecomCallStateException = readIdentifier(bundle, "telecomCallStateException"),
      callCapableAccountsQueryException = readIdentifier(bundle, "callCapableAccountsQueryException"),
      telecomContextPackage = readIdentifier(bundle, "telecomContextPackage"),
      telecomContextOpPackage = readIdentifier(bundle, "telecomContextOpPackage"),
      telecomBinderProbeState = readState(bundle, "telecomBinderProbeState", binderProbeStates),
      telecomBinderDescriptorState = readState(bundle, "telecomBinderDescriptorState", binderDescriptorStates),
      telecomBinderSignatureState = readState(bundle, "telecomBinderSignatureState", binderSignatureStates),
      telecomBinderCallState = readState(bundle, "telecomBinderCallState", callStates),
      telecomBinderCallStateException = readIdentifier(bundle, "telecomBinderCallStateException"),
      telecomBinderAccountsState = appTelecom.accountsState,
      telecomBinderAccountsQueryException = appTelecom.accountsQueryException,
      telecomBinderAccountCount = appTelecom.accountCount,
      telecomBinderSelectedVoiceAccountMatch = appTelecom.selectedVoiceAccountMatch.takeIf(accountMatchStates::contains)
        ?: ShizukuPreflightState.NOT_CHECKABLE,
      telecomBinderAccountListMatch = appTelecom.accountListMatch.takeIf(accountListMatchStates::contains)
        ?: ShizukuPreflightState.NOT_CHECKABLE,
      )
    }

    private fun readState(bundle: Bundle, key: String, allowedStates: Set<String>): String = try {
      bundle.getString(key)?.takeIf(allowedStates::contains) ?: ShizukuPreflightState.NOT_CHECKABLE
    } catch (_: RuntimeException) {
      ShizukuPreflightState.NOT_CHECKABLE
    }

    private fun readCount(bundle: Bundle, key: String): Int? = try {
      bundle.getInt(key, -1).takeIf { count -> count >= 0 }
    } catch (_: RuntimeException) {
      null
    }

    private fun readIdentifier(bundle: Bundle, key: String): String = try {
      bundle.getString(key)?.takeIf { value -> value.length <= 255 && IDENTIFIER.matches(value) } ?: "unknown"
    } catch (_: RuntimeException) {
      "unknown"
    }

    private val IDENTIFIER = Regex("[A-Za-z0-9_.]{1,255}")
  }
}
