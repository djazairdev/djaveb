package dev.djaveb.bridge

import android.Manifest
import android.app.NotificationManager
import android.app.role.RoleManager
import android.content.Context
import android.content.ComponentName
import android.content.pm.PackageManager
import android.os.Build
import android.telecom.TelecomManager

internal data class CallControlReadiness(
  val roleAvailable: Boolean,
  val roleHeld: Boolean,
  val callPermission: String,
  val selectedSimSlot: Int,
  val selectedCarrierApproved: Boolean,
  val selectedAccountMatch: String,
  val callState: String,
  val inCallServiceBound: Boolean,
  val inCallServiceDeclared: Boolean,
  val attemptState: String,
  val notificationsEnabled: Boolean,
  val fullScreenCallUi: Boolean,
  val canStartApprovedAttempt: Boolean,
  val blockingReason: String,
) {
  fun toBridgeMap(): Map<String, Any> = mapOf(
    "roleAvailable" to roleAvailable,
    "roleHeld" to roleHeld,
    "callPermission" to callPermission,
    "selectedSimSlot" to selectedSimSlot,
    "selectedCarrierApproved" to selectedCarrierApproved,
    "selectedAccountMatch" to selectedAccountMatch,
    "callState" to callState,
    "inCallServiceBound" to inCallServiceBound,
    "inCallServiceDeclared" to inCallServiceDeclared,
    "attemptState" to attemptState,
    "notificationsEnabled" to notificationsEnabled,
    "fullScreenCallUi" to fullScreenCallUi,
    "canStartApprovedAttempt" to canStartApprovedAttempt,
    "blockingReason" to blockingReason,
  )

  companion object {
    fun inspect(context: Context): CallControlReadiness {
      val roleManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) context.getSystemService(RoleManager::class.java) else null
      val roleAvailable = roleManager?.isRoleAvailable(RoleManager.ROLE_DIALER) == true
      val roleHeld = roleManager?.isRoleHeld(RoleManager.ROLE_DIALER) == true
      val callPermission = if (context.checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED) "granted" else "denied"
      val setup = NativeSetupReadiness.inspect(context, false, "unknown")
      val selectedSlot = setup.selectedSimSlot
      val selectedAccountMatch = SelectedCallAccountResolver.resolve(context, selectedSlot).status
      val selectedCarrierApproved = setup.sims.firstOrNull { sim -> sim["slotIndex"] == selectedSlot }
        ?.get("carrierLabel")
        ?.toString()
        ?.trim()
        ?.equals(APPROVED_CARRIER, ignoreCase = true) == true
      val callState = try {
        if (context.getSystemService(TelecomManager::class.java)?.isInCall == true) "in_call" else "idle"
      } catch (_: SecurityException) {
        "permission_denied"
      } catch (_: RuntimeException) {
        "not_checkable"
      }
      val attempt = CallAttemptLedger(context.applicationContext).use { ledger -> ledger.quarantineInterruptedAttempt() }
      val notificationsEnabled = context.getSystemService(NotificationManager::class.java)?.areNotificationsEnabled() == true &&
        (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
      val fullScreenCallUi = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        context.getSystemService(NotificationManager::class.java)?.canUseFullScreenIntent() == true
      } else {
        true
      }
      val attemptState = attempt?.state ?: "unused"
      val serviceBound = CallControlState.isInCallServiceBound()
      val serviceDeclared = hasValidInCallService(context)
      val blockingReason = when {
        !roleAvailable -> "dialer_role_unavailable"
        !roleHeld -> "dialer_role_required"
        callPermission != "granted" -> "call_permission_required"
        !CallControlPolicy.isApprovedSimIndex(selectedSlot) -> "approved_sim_required"
        !selectedCarrierApproved -> "approved_carrier_required"
        selectedAccountMatch == "unavailable" || selectedAccountMatch == "selected_sim_unavailable" -> "selected_sim_unavailable"
        selectedAccountMatch == "permission_denied" -> "selected_sim_permission_denied"
        selectedAccountMatch == ShizukuTelecomPreflight.NO_MATCH -> "selected_sim_no_match"
        selectedAccountMatch == ShizukuTelecomPreflight.AMBIGUOUS -> "selected_sim_ambiguous"
        selectedAccountMatch != ShizukuTelecomPreflight.MATCHED -> "selected_sim_not_checkable"
        callState == "in_call" -> "call_already_active"
        callState == "permission_denied" -> "call_state_permission_denied"
        callState != "idle" -> "call_state_not_checkable"
        attemptState != "unused" -> "one_shot_attempt_already_used"
        !serviceDeclared -> "in_call_service_declaration_invalid"
        !notificationsEnabled -> "notifications_permission_required"
        !fullScreenCallUi -> "full_screen_call_ui_unavailable"
        !BuildConfig.DEBUG -> "debug_test_only"
        else -> "ready"
      }
      val isReady = blockingReason == "ready"
      return CallControlReadiness(
        roleAvailable,
        roleHeld,
        callPermission,
        selectedSlot,
        selectedCarrierApproved,
        selectedAccountMatch,
        callState,
        serviceBound,
        serviceDeclared,
        attemptState,
        notificationsEnabled,
        fullScreenCallUi,
        isReady,
        blockingReason,
      )
    }

    private fun hasValidInCallService(context: Context): Boolean = try {
      val component = ComponentName(context, DjavebInCallService::class.java)
      val serviceInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        context.packageManager.getServiceInfo(component, PackageManager.ComponentInfoFlags.of(PackageManager.GET_META_DATA.toLong()))
      } else {
        @Suppress("DEPRECATION")
        context.packageManager.getServiceInfo(component, PackageManager.GET_META_DATA)
      }
      serviceInfo.exported && serviceInfo.permission == android.Manifest.permission.BIND_INCALL_SERVICE &&
        serviceInfo.metaData?.getBoolean("android.telecom.IN_CALL_SERVICE_UI") == true
    } catch (_: PackageManager.NameNotFoundException) {
      false
    } catch (_: SecurityException) {
      false
    }

    private const val APPROVED_CARRIER = "Djezzy"
  }
}
