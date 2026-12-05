package dev.djaveb.bridge

internal data class M21DialCommand(
  val commandId: String,
  val runId: String,
  val expiresAtMs: Long,
  val sessionGeneration: Int,
  val leaseId: String,
  val leaseGeneration: Int,
)

internal data class M21EndCommand(
  val commandId: String,
  val runId: String,
  val cause: M21EndCause,
  val sessionGeneration: Int,
  val leaseId: String,
  val leaseGeneration: Int,
)

internal enum class M21EndCause {
  REMOTE_STOP,
  RUN_CANCELLED,
  LEASE_LOST,
}

internal enum class M21LocalStopReason {
  LEASE_LOST,
  READINESS_LOST,
  HEARTBEAT_LOST,
  DURATION_CAP,
  BACKEND_LOSS_GRACE,
}

internal enum class M21ObservedCallState {
  IDLE,
  DIALING,
  RINGING,
  ANSWERED,
  BUSY,
  UNANSWERED,
  TERMINATING,
  ENDED,
  CLEANUP_CONFIRMED,
  CLEANUP_UNCONFIRMED,
}

internal sealed interface M21ControllerResult {
  data object Accepted : M21ControllerResult
  data class RejectedBeforeAction(val reason: M21RejectReason) : M21ControllerResult
  data object Ambiguous : M21ControllerResult
}

internal enum class M21RejectReason {
  NOT_READY,
  BUSY,
  EXPIRED,
  STALE,
  INTERNAL,
}

internal interface M20CallController {
  fun handleDial(command: M21DialCommand): M21ControllerResult
  fun handleEnd(command: M21EndCommand): M21ControllerResult
  fun requestLocalStop(reason: M21LocalStopReason): M21ControllerResult
  val currentObservedState: M21ObservedCallState
}

internal interface M21CallLifecycleSink {
  fun onObserved(
    from: M21ObservedCallState,
    to: M21ObservedCallState,
    observedAtMs: Long,
    commandId: String,
    runId: String,
  )
}
