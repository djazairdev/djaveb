package dev.djaveb.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.ServiceState
import android.telephony.TelephonyManager
import rikka.shizuku.Shizuku

internal data class GatewayCallReadinessInputs(
  val shizukuReady: Boolean,
  val simReady: Boolean,
  val cellularService: Boolean,
  val idleNoActiveCall: Boolean,
  val controllerIdle: Boolean,
  val quarantined: Boolean,
)

internal object GatewayCallReadiness {
  fun inspect(context: Context, controller: M20CallController?, quarantined: Boolean): GatewayCallReadinessInputs {
    val smsReadiness = GatewayReadiness.inspect(context)
    val hasPhonePermission = context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
    val controllerState = runCatching { controller?.currentObservedState }.getOrNull()
    val controllerIdle = controller != null && controllerState == M21ObservedCallState.IDLE
    val telephonyIdle = hasPhonePermission && isTelephonyIdle(context)
    return GatewayCallReadinessInputs(
      shizukuReady = isShizukuReady(context),
      simReady = smsReadiness.selectedSubscriptionActive && smsReadiness.isDjezzyCarrier,
      cellularService = hasPhonePermission && hasCellularService(context),
      idleNoActiveCall = telephonyIdle && (controller == null || controllerState == M21ObservedCallState.IDLE),
      controllerIdle = controllerIdle,
      quarantined = quarantined,
    )
  }

  private fun isShizukuReady(context: Context): Boolean {
    if (ShizukuManagerVersion.read(context) == null) return false
    if (runCatching { Shizuku.pingBinder() }.getOrDefault(false) != true) return false
    return runCatching { Shizuku.checkSelfPermission() }.getOrDefault(PackageManager.PERMISSION_DENIED) == PackageManager.PERMISSION_GRANTED
  }

  private fun isTelephonyIdle(context: Context): Boolean = try {
    context.getSystemService(TelephonyManager::class.java)?.callState == TelephonyManager.CALL_STATE_IDLE
  } catch (_: RuntimeException) {
    false
  } catch (_: SecurityException) {
    false
  }

  private fun hasCellularService(context: Context): Boolean = try {
    val telephony = context.getSystemService(TelephonyManager::class.java) ?: return false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      telephony.serviceState?.state == ServiceState.STATE_IN_SERVICE
    } else {
      @Suppress("DEPRECATION")
      telephony.simState == TelephonyManager.SIM_STATE_READY && telephony.networkOperator?.isNotBlank() == true
    }
  } catch (_: RuntimeException) {
    false
  } catch (_: SecurityException) {
    false
  }
}
