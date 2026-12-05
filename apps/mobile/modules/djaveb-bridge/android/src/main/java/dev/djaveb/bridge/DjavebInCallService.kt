package dev.djaveb.bridge

import android.telecom.Call
import android.telecom.InCallService
import android.content.Intent

class DjavebInCallService : InCallService() {
  private lateinit var attemptLedger: CallAttemptLedger

  override fun onCreate() {
    super.onCreate()
    attemptLedger = CallAttemptLedger(applicationContext)
    CallAttemptWatchdog.attach(applicationContext)
    CallControlState.attach(this)
  }

  override fun onCallAdded(call: Call) {
    super.onCallAdded(call)
    val attempt = attemptLedger.quarantineInterruptedAttempt()
    val outgoingAttemptId = attemptId(call)
    val selectedSlot = NativeSetupReadiness.inspect(applicationContext, false, "unknown").selectedSimSlot
    val selectedAccount = SelectedCallAccountResolver.resolve(applicationContext, selectedSlot)
    val facts = CallOwnershipFacts(
      callDirection = call.details.callDirection,
      selectedAccountMatches = selectedAccount.handle != null && selectedAccount.handle == call.details.accountHandle,
      outgoingAttemptId = outgoingAttemptId,
      activeAttemptId = attempt?.attemptId,
      attemptState = attempt?.state,
    )
    val isOwned = CallControlPolicy.isOwnedOutgoingCall(facts)
    val attemptAwaitingCorrelation = attempt != null &&
      attempt.state in setOf(CallAttemptLedger.DISPATCHING, CallAttemptLedger.QUARANTINED) &&
      attempt.dispatchStartedElapsedMs != null && attempt.finishedElapsedMs == null
    val unmatchedOutgoing = call.details.callDirection == Call.Details.DIRECTION_OUTGOING &&
      attemptAwaitingCorrelation && outgoingAttemptId != attempt?.attemptId
    if (unmatchedOutgoing || (outgoingAttemptId != null && attempt?.attemptId == outgoingAttemptId && !isOwned)) {
      CallAttemptWatchdog.onAmbiguousOwnership()
    }
    CallControlState.add(call, outgoingAttemptId.takeIf { isOwned })
  }

  override fun onCallRemoved(call: Call) {
    val managedCall = CallControlState.findByCall(call)
    if (managedCall != null) CallUiNotification.cancel(this, managedCall)
    CallControlState.removeCall(call)
    super.onCallRemoved(call)
  }

  override fun onDestroy() {
    CallControlState.detach(this)
    if (::attemptLedger.isInitialized) attemptLedger.close()
    super.onDestroy()
  }

  override fun onCallAudioStateChanged(audioState: android.telecom.CallAudioState) {
    super.onCallAudioStateChanged(audioState)
    CallControlState.onAudioStateChanged(audioState.isMuted, audioState.route, audioState.supportedRouteMask)
  }

  internal fun changeMute(isMuted: Boolean) {
    setMuted(isMuted)
  }

  internal fun changeRoute(route: Int) {
    setAudioRoute(route)
  }

  internal fun presentCallUi(managedCall: ManagedCall) {
    if (CallUiNotification.show(this, managedCall)) return
    try {
      startActivity(
        Intent(this, DjavebCallActivity::class.java)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
      )
    } catch (_: RuntimeException) {
      try {
        getSystemService(android.telecom.TelecomManager::class.java)?.showInCallScreen(false)
      } catch (_: RuntimeException) {
        if (managedCall.attemptId != null) CallAttemptWatchdog.onUserStop(managedCall)
      }
    }
  }

  private fun attemptId(call: Call): String? = CallAttemptExtras.extractAttemptId { key ->
    call.details.intentExtras?.getString(key)
  }
}

internal object CallAttemptExtras {
  fun extractAttemptId(readStringExtra: (String) -> String?): String? = try {
    readStringExtra(CallAttemptDispatcher.EXTRA_ATTEMPT_ID)
  } catch (_: RuntimeException) {
    null
  }
}
