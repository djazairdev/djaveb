package dev.djaveb.bridge

import android.telecom.Call
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet

internal data class CallUiSnapshot(
  val id: String,
  val state: Int,
  val address: String?,
  val isIncoming: Boolean,
  val canAnswer: Boolean,
  val canHold: Boolean,
  val canMerge: Boolean,
  val canSwap: Boolean,
  val canSeparate: Boolean,
  val isHeld: Boolean,
  val isMuted: Boolean,
  val isOwnedAttempt: Boolean,
  val audioRoute: Int,
  val supportedAudioRoutes: Int,
  val videoState: Int,
  val correlationUnverified: Boolean,
  val callControlQuarantined: Boolean,
)

internal data class ManagedCall(
  val id: String,
  val call: Call,
  var attemptId: String?,
  var callback: Call.Callback? = null,
  var disconnecting: Boolean = false,
)

internal object CallControlState {
  private val calls = linkedMapOf<String, ManagedCall>()
  private val listeners = CopyOnWriteArraySet<() -> Unit>()
  private var audioMuted = false
  private var audioRoute = android.telecom.CallAudioState.ROUTE_EARPIECE
  private var supportedAudioRoutes = android.telecom.CallAudioState.ROUTE_EARPIECE
  private var service: DjavebInCallService? = null

  @Synchronized
  fun attach(inCallService: DjavebInCallService) {
    service = inCallService
    publish()
  }

  @Synchronized
  fun detach(inCallService: DjavebInCallService) {
    if (service === inCallService) service = null
    publish()
  }

  @Synchronized
  fun add(call: Call, attemptId: String?) {
    if (calls.values.any { managedCall -> managedCall.call === call }) return
    val existingAttempt = attemptId?.let { activeId -> calls.values.firstOrNull { managedCall -> managedCall.attemptId == activeId } }
    val duplicateAttempt = existingAttempt != null
    if (duplicateAttempt) {
      existingAttempt?.attemptId = null
      CallAttemptWatchdog.onAmbiguousOwnership()
    }
    val managedCall = ManagedCall(UUID.randomUUID().toString(), call, if (duplicateAttempt) null else attemptId)
    calls[managedCall.id] = managedCall
    managedCall.callback = object : Call.Callback() {
      override fun onStateChanged(call: Call, state: Int) {
        onCallStateChanged(managedCall, state)
      }

      override fun onDetailsChanged(call: Call, details: Call.Details) {
        publish()
      }

      override fun onCallDestroyed(call: Call) {
        remove(managedCall.id)
      }
    }
    call.registerCallback(requireNotNull(managedCall.callback))
    if (managedCall.attemptId != null) CallAttemptWatchdog.onOwnedCallAdded(managedCall)
    publish()
  }

  @Synchronized
  fun remove(id: String) {
    val current = calls[id] ?: return
    if (current.attemptId != null && current.call.state != Call.STATE_DISCONNECTED) {
      CallAttemptWatchdog.onOwnedCallEnded(current)
      publish()
      return
    }
    val removed = calls.remove(id) ?: return
    removed.callback?.let(removed.call::unregisterCallback)
    service?.let { context -> CallUiNotification.cancel(context, removed) }
    if (removed.attemptId != null) CallAttemptWatchdog.onOwnedCallEnded(removed)
    publish()
  }

  @Synchronized
  fun removeOwnedCallAfterConfirmedEnd(call: Call) {
    val managedCall = calls.values.firstOrNull { it.call === call } ?: return
    if (managedCall.attemptId == null || call.state != Call.STATE_DISCONNECTED) return
    calls.remove(managedCall.id)
    managedCall.callback?.let(call::unregisterCallback)
    service?.let { context -> CallUiNotification.cancel(context, managedCall) }
    managedCall.attemptId = null
    publish()
  }

  @Synchronized
  fun all(): List<ManagedCall> = calls.values.toList()

  @Synchronized
  fun findByCall(call: Call): ManagedCall? = calls.values.firstOrNull { managedCall -> managedCall.call === call }

  @Synchronized
  fun removeCall(call: Call) {
    calls.values.firstOrNull { managedCall -> managedCall.call === call }?.let { managedCall -> remove(managedCall.id) }
  }

  @Synchronized
  fun find(id: String): ManagedCall? = calls[id]

  @Synchronized
  fun snapshots(): List<CallUiSnapshot> = calls.values.map(::snapshot)

  fun addListener(listener: () -> Unit) {
    listeners.add(listener)
    listener()
  }

  fun removeListener(listener: () -> Unit) {
    listeners.remove(listener)
  }

  fun answer(id: String) {
    find(id)?.call?.let { call -> call.answer(call.details.videoState) }
  }

  fun reject(id: String) {
    find(id)?.call?.reject(false, null)
  }

  fun disconnect(id: String) {
    val managedCall = find(id) ?: return
    managedCall.disconnecting = true
    if (managedCall.attemptId != null) CallAttemptWatchdog.onUserStop(managedCall) else managedCall.call.disconnect()
  }

  fun setMuted(isMuted: Boolean) {
    audioMuted = isMuted
    service?.changeMute(isMuted)
    publish()
  }

  fun setHeld(id: String, isHeld: Boolean) {
    val call = find(id)?.call ?: return
    if (isHeld) call.hold() else call.unhold()
  }

  fun playDtmf(id: String, digit: Char) {
    if (digit !in '0'..'9' && digit !in "*#") return
    find(id)?.call?.playDtmfTone(digit)
  }

  fun stopDtmf(id: String) {
    find(id)?.call?.stopDtmfTone()
  }

  fun merge(id: String) {
    find(id)?.call?.mergeConference()
  }

  fun swap(id: String) {
    find(id)?.call?.swapConference()
  }

  fun separate(id: String) {
    find(id)?.call?.splitFromConference()
  }

  fun setAudioRoute(route: Int) {
    service?.changeRoute(route)
  }

  @Synchronized
  fun isInCallServiceBound(): Boolean = service != null

  @Synchronized
  fun stopOwnedAttempt(): Boolean {
    val managedCall = calls.values.singleOrNull { call -> call.attemptId != null }
    if (managedCall == null) {
      val context = service ?: return false
      CallAttemptLedger(context.applicationContext).use { ledger ->
        val attempt = ledger.read() ?: return false
        if (attempt.state in setOf(CallAttemptLedger.DISPATCHING, CallAttemptLedger.ACTIVE, CallAttemptLedger.TERMINATING)) {
          ledger.markQuarantined(attempt.attemptId)
        }
      }
      return false
    }
    managedCall.disconnecting = true
    CallAttemptWatchdog.onUserStop(managedCall)
    return true
  }

  @Synchronized
  fun onAudioStateChanged(isMuted: Boolean, route: Int, supportedRoutes: Int) {
    audioMuted = isMuted
    audioRoute = route
    supportedAudioRoutes = supportedRoutes
    publish()
  }

  @Synchronized
  private fun onCallStateChanged(managedCall: ManagedCall, state: Int) {
    val attemptId = managedCall.attemptId
    if (attemptId != null && state == Call.STATE_ACTIVE) CallAttemptWatchdog.onOwnedCallConnected(managedCall)
    if (attemptId != null && state == Call.STATE_DISCONNECTED) CallAttemptWatchdog.onOwnedCallEnded(managedCall)
    publish()
  }

  @Synchronized
  private fun publish() {
    service?.let { inCallService -> calls.values.forEach(inCallService::presentCallUi) }
    listeners.forEach { listener -> listener() }
  }

  private fun snapshot(managedCall: ManagedCall): CallUiSnapshot {
    val details = managedCall.call.details
    val handle = details.handle
    val address = if (details.handlePresentation == android.telecom.TelecomManager.PRESENTATION_ALLOWED && handle?.schemeSpecificPart?.isNotBlank() == true) {
      android.telephony.PhoneNumberUtils.formatNumber(handle.schemeSpecificPart, null)
    } else null
    return CallUiSnapshot(
      id = managedCall.id,
      state = managedCall.call.state,
      address = address,
      isIncoming = details.callDirection == Call.Details.DIRECTION_INCOMING,
      canAnswer = managedCall.call.state == Call.STATE_RINGING,
      canHold = details.callCapabilities and Call.Details.CAPABILITY_HOLD != 0,
      canMerge = details.callCapabilities and Call.Details.CAPABILITY_MERGE_CONFERENCE != 0,
      canSwap = details.callCapabilities and Call.Details.CAPABILITY_SWAP_CONFERENCE != 0,
      canSeparate = details.callCapabilities and Call.Details.CAPABILITY_SEPARATE_FROM_CONFERENCE != 0,
      isHeld = managedCall.call.state == Call.STATE_HOLDING,
      isMuted = audioMuted,
      isOwnedAttempt = managedCall.attemptId != null,
      audioRoute = audioRoute,
      supportedAudioRoutes = supportedAudioRoutes,
      videoState = details.videoState,
      correlationUnverified = CallAttemptWatchdog.isOwnershipAmbiguous(),
      callControlQuarantined = CallAttemptWatchdog.isAttemptQuarantined(),
    )
  }

}
