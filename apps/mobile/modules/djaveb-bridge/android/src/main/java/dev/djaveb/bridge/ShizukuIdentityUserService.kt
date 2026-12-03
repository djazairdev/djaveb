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

  override fun getReadOnlyCapabilitySnapshot(): Bundle {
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
    bundle.putString("telecomCallState", telecomCallState(canCheckShellCapabilities))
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

  private fun telecomCallState(canCheck: Boolean): String {
    val serviceContext = context ?: return ShizukuPreflightState.NOT_CHECKABLE
    if (!canCheck) return ShizukuPreflightState.NOT_CHECKABLE
    val isInCall = try {
      serviceContext.getSystemService(TelecomManager::class.java)?.isInCall
    } catch (_: RuntimeException) {
      null
    }
    return ShizukuPreflightState.callState(isInCall)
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
