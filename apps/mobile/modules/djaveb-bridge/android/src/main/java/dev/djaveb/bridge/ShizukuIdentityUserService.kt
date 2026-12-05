package dev.djaveb.bridge

import android.content.Context
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Process
import android.telecom.TelecomManager
import androidx.annotation.Keep

@Keep
class ShizukuIdentityUserService : IShizukuIdentityUserService.Stub {
  private var context: Context? = null

  @Keep
  constructor(context: Context) : super() {
    this.context = context
  }

  constructor() : super() {
    context = null
  }

  override fun getUserServiceUid() = Process.myUid()

  override fun getReadOnlyCapabilitySnapshot(selectedSimSlot: Int): Bundle {
    val canCheckShellCapabilities = Process.myUid() == ShizukuUserServiceIdentityPolicy.SHELL_UID
    val bundle = Bundle()
    bundle.putString("callPhonePermission", permissionState(CALL_PHONE_PERMISSION, canCheckShellCapabilities))
    bundle.putString("answerPhoneCallsPermission", permissionState(ANSWER_PHONE_CALLS_PERMISSION, canCheckShellCapabilities))
    bundle.putString("callAudioInterceptionPermission", permissionState(CALL_AUDIO_INTERCEPTION_PERMISSION, canCheckShellCapabilities))
    bundle.putString("captureAudioOutputPermission", permissionState(CAPTURE_AUDIO_OUTPUT_PERMISSION, canCheckShellCapabilities))
    bundle.putString("recordAudioPermission", permissionState(RECORD_AUDIO_PERMISSION, canCheckShellCapabilities))
    bundle.putString("readPhoneStatePermission", permissionState(READ_PHONE_STATE_PERMISSION, canCheckShellCapabilities))
    bundle.putString("modifyPhoneStatePermission", permissionState(MODIFY_PHONE_STATE_PERMISSION, canCheckShellCapabilities))
    bundle.putString("modifyAudioRoutingPermission", permissionState(MODIFY_AUDIO_ROUTING_PERMISSION, canCheckShellCapabilities))
    bundle.putString("telephonyCallingFeature", telephonyCallingFeature(canCheckShellCapabilities))
    val telecomPreflight = telecomPreflight(context, canCheckShellCapabilities)
    bundle.putString("telecomManagerAccess", telecomPreflight.managerAccess)
    bundle.putString("telecomCallState", telecomPreflight.callState)
    bundle.putString("telecomCallStateException", telecomPreflight.callStateException)
    bundle.putString("callCapableAccountsState", telecomPreflight.accountsState)
    bundle.putString("callCapableAccountsQueryException", telecomPreflight.accountsQueryException)
    bundle.putInt("callCapableAccountCount", telecomPreflight.accountCount ?: -1)
    bundle.putString("selectedVoiceAccountMatch", telecomPreflight.selectedVoiceAccountMatch)
    bundle.putString("telecomContextPackage", telecomPreflight.contextPackageName)
    bundle.putString("telecomContextOpPackage", telecomPreflight.contextOpPackageName)
    val binderPreflight = context?.let { serviceContext ->
      ShizukuTelecomBinderPreflight.inspect(serviceContext)
    } ?: ShizukuTelecomBinderPreflight.notCheckable()
    bundle.putString("telecomBinderProbeState", binderPreflight.probeState)
    bundle.putString("telecomBinderDescriptorState", binderPreflight.descriptorState)
    bundle.putString("telecomBinderSignatureState", binderPreflight.signatureState)
    bundle.putString("telecomBinderCallState", binderPreflight.callState)
    bundle.putString("telecomBinderCallStateException", binderPreflight.callStateException)
    bundle.putString("telecomBinderAccountsState", binderPreflight.accountsState)
    bundle.putString("telecomBinderAccountsQueryException", binderPreflight.accountsQueryException)
    bundle.putInt("telecomBinderAccountCount", binderPreflight.accountCount ?: -1)
    bundle.putString("telecomBinderSelectedVoiceAccountMatch", binderPreflight.selectedVoiceAccountMatch)
    binderPreflight.accountHandles?.let { handles ->
      bundle.putParcelableArrayList(ShizukuTelecomBinderPreflight.ACCOUNT_HANDLES_KEY, ArrayList(handles))
    }
    return bundle
  }

  override fun destroy() {
    System.exit(0)
  }

  private fun permissionState(permissionName: String, canCheck: Boolean): String {
    val serviceContext = context ?: return ShizukuPreflightState.NOT_CHECKABLE
    if (!canCheck) return ShizukuPreflightState.NOT_CHECKABLE
    val isGranted = try {
      serviceContext.checkSelfPermission(permissionName) == PackageManager.PERMISSION_GRANTED
    } catch (_: RuntimeException) {
      null
    }
    return ShizukuPreflightState.permissionState(isGranted)
  }

  private fun telephonyCallingFeature(canCheck: Boolean): String {
    val serviceContext = context ?: return ShizukuPreflightState.NOT_CHECKABLE
    if (!canCheck) return ShizukuPreflightState.NOT_CHECKABLE
    val isAvailable = try {
      serviceContext.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY_CALLING)
    } catch (_: RuntimeException) {
      null
    }
    return ShizukuPreflightState.featureState(isAvailable)
  }

  private fun telecomPreflight(serviceContext: Context?, canCheck: Boolean): ShizukuTelecomPreflight {
    serviceContext ?: return ShizukuTelecomPreflight.notCheckable("unavailable", "unavailable")
    val contextPackageName = runCatching { serviceContext.packageName }.getOrDefault("unavailable")
    val contextOpPackageName = runCatching { serviceContext.opPackageName }.getOrDefault("unavailable")
    if (!canCheck) return ShizukuTelecomPreflight.notCheckable(contextPackageName, contextOpPackageName)
    val telecomManager = try {
      serviceContext.getSystemService(TelecomManager::class.java)
    } catch (exception: RuntimeException) {
      return ShizukuTelecomPreflight.managerQueryFailed(
        contextPackageName,
        contextOpPackageName,
        exception.javaClass.simpleName.ifBlank { "RuntimeException" },
      )
    }
    if (telecomManager == null) return ShizukuTelecomPreflight.managerUnavailable(contextPackageName, contextOpPackageName)
    var callStateReason = ShizukuTelecomPreflight.OBSERVED
    var callStateException = "none"
    val callState = try {
      ShizukuPreflightState.callState(telecomManager.isInCall)
    } catch (exception: SecurityException) {
      callStateReason = ShizukuTelecomPreflight.PERMISSION_DENIED
      callStateException = exception.javaClass.simpleName
      ShizukuPreflightState.NOT_CHECKABLE
    } catch (exception: UnsupportedOperationException) {
      callStateReason = ShizukuTelecomPreflight.UNSUPPORTED
      callStateException = exception.javaClass.simpleName
      ShizukuPreflightState.NOT_CHECKABLE
    } catch (exception: RuntimeException) {
      callStateReason = ShizukuTelecomPreflight.QUERY_FAILED
      callStateException = exception.javaClass.simpleName.ifBlank { "RuntimeException" }
      ShizukuPreflightState.NOT_CHECKABLE
    }
    val accounts = try {
      telecomManager.callCapablePhoneAccounts
    } catch (exception: SecurityException) {
      return ShizukuTelecomPreflight.accountsNotReadable(
        callState,
        callStateReason,
        callStateException,
        ShizukuTelecomPreflight.PERMISSION_DENIED,
        exception.javaClass.simpleName,
        contextPackageName,
        contextOpPackageName,
      )
    } catch (exception: UnsupportedOperationException) {
      return ShizukuTelecomPreflight.accountsNotReadable(
        callState,
        callStateReason,
        callStateException,
        ShizukuTelecomPreflight.UNSUPPORTED,
        exception.javaClass.simpleName,
        contextPackageName,
        contextOpPackageName,
      )
    } catch (exception: RuntimeException) {
      return ShizukuTelecomPreflight.accountsQueryFailed(
        callState,
        callStateReason,
        callStateException,
        ShizukuTelecomPreflight.QUERY_FAILED,
        exception.javaClass.simpleName.ifBlank { "RuntimeException" },
        contextPackageName,
        contextOpPackageName,
      )
    }
    return ShizukuTelecomPreflight.readable(
      callState,
      accounts.size,
      ShizukuTelecomPreflight.NOT_CHECKABLE,
      contextPackageName,
      contextOpPackageName,
    )
  }

  private companion object {
    const val CALL_PHONE_PERMISSION = "android.permission.CALL_PHONE"
    const val ANSWER_PHONE_CALLS_PERMISSION = "android.permission.ANSWER_PHONE_CALLS"
    const val CALL_AUDIO_INTERCEPTION_PERMISSION = "android.permission.CALL_AUDIO_INTERCEPTION"
    const val CAPTURE_AUDIO_OUTPUT_PERMISSION = "android.permission.CAPTURE_AUDIO_OUTPUT"
    const val RECORD_AUDIO_PERMISSION = "android.permission.RECORD_AUDIO"
    const val READ_PHONE_STATE_PERMISSION = "android.permission.READ_PHONE_STATE"
    const val MODIFY_PHONE_STATE_PERMISSION = "android.permission.MODIFY_PHONE_STATE"
    const val MODIFY_AUDIO_ROUTING_PERMISSION = "android.permission.MODIFY_AUDIO_ROUTING"
  }
}
