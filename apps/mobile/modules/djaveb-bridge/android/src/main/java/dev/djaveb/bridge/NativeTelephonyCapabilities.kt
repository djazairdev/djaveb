package dev.djaveb.bridge

import android.content.pm.PackageManager

internal fun interface TelephonyFeatureSource {
  fun hasTelephonyHardwareFeature(): Boolean
}

internal class PackageManagerTelephonyFeatureSource(
  private val packageManager: PackageManager,
) : TelephonyFeatureSource {
  override fun hasTelephonyHardwareFeature() = packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)
}

internal data class NativeTelephonyCapabilities(
  val telephonyHardwareFeatureAvailable: Boolean,
  val callAudioCompatibility: String = CALL_AUDIO_COMPATIBILITY_UNKNOWN,
  val liveCallRoutingAvailable: Boolean = false,
) {
  fun toBridgeMap(): Map<String, Any> = mapOf(
    "telephonyHardwareFeatureAvailable" to telephonyHardwareFeatureAvailable,
    "callAudioCompatibility" to callAudioCompatibility,
    "liveCallRoutingAvailable" to liveCallRoutingAvailable,
  )

  companion object {
    const val CALL_AUDIO_COMPATIBILITY_UNKNOWN = "unknown"

    fun inspect(source: TelephonyFeatureSource) = NativeTelephonyCapabilities(
      telephonyHardwareFeatureAvailable = source.hasTelephonyHardwareFeature(),
    )
  }
}
