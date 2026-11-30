package dev.djaveb.bridge

internal class RecordingTelephonyFeatureSource(
  private val isTelephonyHardwareFeatureAvailable: Boolean,
) : TelephonyFeatureSource {
  var readCount = 0
    private set

  override fun hasTelephonyHardwareFeature(): Boolean {
    readCount += 1
    return isTelephonyHardwareFeatureAvailable
  }
}

internal object NativeTelephonyCapabilitiesContractTest {
  @JvmStatic
  fun main(args: Array<String>) {
    verifyCapabilities(true)
    verifyCapabilities(false)
  }

  private fun verifyCapabilities(expectedTelephonyFeature: Boolean) {
    val source = RecordingTelephonyFeatureSource(expectedTelephonyFeature)
    val report = NativeTelephonyCapabilities.inspect(source)
    val bridgeMap = report.toBridgeMap()

    check(source.readCount == 1)
    check(report.telephonyHardwareFeatureAvailable == expectedTelephonyFeature)
    check(report.callAudioCompatibility == NativeTelephonyCapabilities.CALL_AUDIO_COMPATIBILITY_UNKNOWN)
    check(!report.liveCallRoutingAvailable)
    check(bridgeMap["telephonyHardwareFeatureAvailable"] == expectedTelephonyFeature)
    check(bridgeMap["callAudioCompatibility"] == "unknown")
    check(bridgeMap["liveCallRoutingAvailable"] == false)
  }
}
