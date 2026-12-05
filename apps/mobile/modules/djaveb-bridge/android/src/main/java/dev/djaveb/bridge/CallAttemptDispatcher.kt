package dev.djaveb.bridge

import android.Manifest
import android.app.role.RoleManager
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.telecom.TelecomManager
import android.telephony.PhoneNumberUtils

internal sealed interface CallDispatchResult {
  data object Accepted : CallDispatchResult
  data class Rejected(val reason: String) : CallDispatchResult
}

internal object CallAttemptDispatcher {
  fun placeCall(context: Context, destination: String, authorizationId: String, ownerAcknowledged: Boolean, finalConfirmationAccepted: Boolean): CallDispatchResult {
    if (!BuildConfig.DEBUG) return rejected("debug_test_only")
    if (destination.isBlank() || !PhoneNumberUtils.isGlobalPhoneNumber(destination)) return rejected("invalid_number")
    if (PhoneNumberUtils.isEmergencyNumber(destination)) return rejected("emergency_number_blocked")
    val readiness = CallControlReadiness.inspect(context)
    if (!readiness.canStartApprovedAttempt) return rejected(readiness.blockingReason())
    if (context.checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) return rejected("call_permission_required")
    val roleManager = context.getSystemService(RoleManager::class.java)
      ?: return rejected("dialer_role_unavailable")
    if (!roleManager.isRoleHeld(RoleManager.ROLE_DIALER)) return rejected("dialer_role_required")
    val selectedSlot = NativeSetupReadiness.inspect(context, false, "unknown").selectedSimSlot
    val account = SelectedCallAccountResolver.resolve(context, selectedSlot)
    val selectedAccount = account.handle ?: return rejected("selected_sim_${account.status}")
    val telecomManager = context.getSystemService(TelecomManager::class.java)
      ?: return rejected("telecom_unavailable")
    if (CallControlState.all().isNotEmpty()) return rejected("call_already_active")
    val isInCall = try {
      telecomManager.isInCall
    } catch (_: SecurityException) {
      return rejected("call_state_permission_denied")
    } catch (_: RuntimeException) {
      return rejected("call_state_not_checkable")
    }
    if (isInCall) return rejected("call_already_active")
    return CallAttemptLedger(context.applicationContext).use { ledger ->
      dispatchWithLedger(context, telecomManager, ledger, authorizationId, ownerAcknowledged, finalConfirmationAccepted, selectedAccount, destination)
    }
  }

  private fun dispatchWithLedger(
    context: Context,
    telecomManager: TelecomManager,
    ledger: CallAttemptLedger,
    authorizationId: String,
    ownerAcknowledged: Boolean,
    finalConfirmationAccepted: Boolean,
    selectedAccount: android.telecom.PhoneAccountHandle,
    destination: String,
  ): CallDispatchResult {
    val preparation = try {
      ledger.prepareAttempt(authorizationId, ownerAcknowledged, finalConfirmationAccepted)
    } catch (_: RuntimeException) {
      return rejected("attempt_ledger_unavailable")
    }
    if (preparation !is CallAttemptPreparation.Created) return rejected("one_shot_attempt_already_used")
    val attempt = preparation.attempt
    if (!ledger.markDispatchStarted(attempt.attemptId)) return rejected("attempt_ledger_conflict")
    val dispatchAttempt = ledger.read() ?: run {
      ledger.markQuarantined(attempt.attemptId)
      return rejected("attempt_ledger_unavailable")
    }
    if (!CallAttemptWatchdog.onDispatchStarted(context.applicationContext, dispatchAttempt)) {
      ledger.markQuarantined(attempt.attemptId)
      return rejected("local_watchdog_unavailable")
    }
    val outgoingExtras = Bundle().apply { putString(EXTRA_ATTEMPT_ID, attempt.attemptId) }
    val extras = Bundle().apply {
      putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, selectedAccount)
      putBundle(TelecomManager.EXTRA_OUTGOING_CALL_EXTRAS, outgoingExtras)
    }
    return try {
      telecomManager.placeCall(Uri.fromParts("tel", destination, null), extras)
      CallDispatchResult.Accepted
    } catch (_: SecurityException) {
      ledger.markQuarantined(attempt.attemptId)
      CallAttemptWatchdog.onDispatchFailure(attempt.attemptId)
      rejected("call_dispatch_denied")
    } catch (_: RuntimeException) {
      ledger.markQuarantined(attempt.attemptId)
      CallAttemptWatchdog.onDispatchFailure(attempt.attemptId)
      rejected("call_dispatch_uncertain")
    }
  }

  private fun rejected(reason: String) = CallDispatchResult.Rejected(reason)

  private fun CallControlReadiness.blockingReason(): String = when {
    !roleAvailable -> "dialer_role_unavailable"
    !roleHeld -> "dialer_role_required"
    callPermission != "granted" -> "call_permission_required"
    !CallControlPolicy.isApprovedSimIndex(selectedSimSlot) -> "approved_sim_required"
    !selectedCarrierApproved -> "approved_carrier_required"
    selectedAccountMatch == "unavailable" || selectedAccountMatch == "selected_sim_unavailable" -> "selected_sim_unavailable"
    selectedAccountMatch == "permission_denied" -> "selected_sim_permission_denied"
    selectedAccountMatch == ShizukuTelecomPreflight.NO_MATCH -> "selected_sim_no_match"
    selectedAccountMatch == ShizukuTelecomPreflight.AMBIGUOUS -> "selected_sim_ambiguous"
    selectedAccountMatch != ShizukuTelecomPreflight.MATCHED -> "selected_sim_not_checkable"
    callState == "in_call" -> "call_already_active"
    callState == "permission_denied" -> "call_state_permission_denied"
    callState != "idle" -> "call_state_not_checkable"
    !inCallServiceDeclared -> "in_call_service_declaration_invalid"
    !notificationsEnabled -> "notifications_permission_required"
    !fullScreenCallUi -> "full_screen_call_ui_unavailable"
    attemptState != "unused" -> "one_shot_attempt_already_used"
    else -> "call_preflight_failed"
  }

  const val EXTRA_ATTEMPT_ID = "dev.djaveb.bridge.extra.ATTEMPT_ID"
}
