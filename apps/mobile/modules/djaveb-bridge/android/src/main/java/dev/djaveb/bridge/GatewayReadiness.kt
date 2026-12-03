package dev.djaveb.bridge

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager

internal data class GatewayReadiness(
  val sendSmsPermission: String,
  val phoneStatePermission: String,
  val notificationPermission: String,
  val selectedSimSlot: Int,
  val slotIndex: Int,
  val carrierLabel: String,
  val selectedSubscriptionActive: Boolean,
  val isDjezzyCarrier: Boolean,
  val model: String,
  val osBuild: String,
) {
  val canStart: Boolean
    get() = sendSmsPermission == "granted" && phoneStatePermission == "granted" &&
      notificationPermission == "granted" && selectedSimSlot == 0 &&
      slotIndex == 0 && isDjezzyCarrier && selectedSubscriptionActive
  val canRunForegroundService: Boolean
    get() = notificationPermission == "granted"

  fun toBridgeMap(hasCredential: Boolean, isRunning: Boolean, isConnected: Boolean, canEncrypt: Boolean): Map<String, Any> = mapOf(
    "sendSmsPermission" to sendSmsPermission,
    "phoneStatePermission" to phoneStatePermission,
    "notificationPermission" to notificationPermission,
    "selectedSimSlot" to selectedSimSlot,
    "slotIndex" to slotIndex,
    "carrierLabel" to carrierLabel,
    "selectedSubscriptionActive" to selectedSubscriptionActive,
    "isDjezzyCarrier" to isDjezzyCarrier,
    "model" to model,
    "osBuild" to osBuild,
    "canStart" to canStart,
    "canRunForegroundService" to canRunForegroundService,
    "hasCredential" to hasCredential,
    "isRunning" to isRunning,
    "isConnected" to isConnected,
    "canEncrypt" to canEncrypt,
  )

  companion object {
    fun inspect(context: Context): GatewayReadiness {
      val preferences = context.getSharedPreferences(DEVICE_SETUP_PREFERENCES, Context.MODE_PRIVATE)
      val selectedSlot = preferences.getInt(SELECTED_SIM_SLOT, -1)
      val hasPhonePermission = hasPermission(context, Manifest.permission.READ_PHONE_STATE)
      val activeSlotZero = if (hasPhonePermission) activeSlotZero(context) else null
      val notificationEnabled = context.getSystemService(NotificationManager::class.java)?.areNotificationsEnabled() == true
      val hasNotificationPermission = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
        hasPermission(context, Manifest.permission.POST_NOTIFICATIONS)
      val notificationState = if (notificationEnabled && hasNotificationPermission) "granted" else "denied"
      val carrier = activeSlotZero?.carrierName?.toString().orEmpty()
      return GatewayReadiness(
        sendSmsPermission = permissionState(context, Manifest.permission.SEND_SMS),
        phoneStatePermission = permissionState(context, Manifest.permission.READ_PHONE_STATE),
        notificationPermission = notificationState,
        selectedSimSlot = selectedSlot,
        slotIndex = activeSlotZero?.simSlotIndex ?: 0,
        carrierLabel = when {
          carrier.contains(DJEZZY_CARRIER, ignoreCase = true) -> CANONICAL_CARRIER_LABEL
          carrier.isBlank() -> UNKNOWN_CARRIER_LABEL
          else -> carrier.trim().take(MAX_CARRIER_LABEL_LENGTH).ifBlank { UNKNOWN_CARRIER_LABEL }
        },
        selectedSubscriptionActive = activeSlotZero != null && selectedSlot == 0,
        isDjezzyCarrier = carrier.contains(DJEZZY_CARRIER, ignoreCase = true),
        model = Build.MODEL.orEmpty().take(MAX_DEVICE_LABEL_LENGTH),
        osBuild = Build.DISPLAY.orEmpty().take(MAX_DEVICE_LABEL_LENGTH),
      )
    }

    private fun activeSlotZero(context: Context): SubscriptionInfo? = try {
      val matches = context.getSystemService(SubscriptionManager::class.java)
        ?.activeSubscriptionInfoList
        .orEmpty()
        .filter { it.simSlotIndex == 0 }
      matches.singleOrNull()
    } catch (_: SecurityException) {
      null
    } catch (_: UnsupportedOperationException) {
      null
    }

    private fun permissionState(context: Context, permission: String): String =
      if (hasPermission(context, permission)) "granted" else "denied"

    private fun hasPermission(context: Context, permission: String): Boolean =
      context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private const val DEVICE_SETUP_PREFERENCES = "device_setup"
    private const val SELECTED_SIM_SLOT = "selected_sim_slot"
    private const val DJEZZY_CARRIER = "djezzy"
    private const val CANONICAL_CARRIER_LABEL = "Djezzy"
    private const val UNKNOWN_CARRIER_LABEL = "unknown"
    private const val MAX_CARRIER_LABEL_LENGTH = 32
    private const val MAX_DEVICE_LABEL_LENGTH = 128
  }
}
