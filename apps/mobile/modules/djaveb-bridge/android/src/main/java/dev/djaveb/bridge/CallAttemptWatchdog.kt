package dev.djaveb.bridge

import android.content.Context

internal object CallAttemptWatchdog {
  fun attach(context: Context) = CallAttemptDeadlineController.attach(context)

  fun onDispatchStarted(context: Context, attempt: CallAttempt): Boolean =
    CallAttemptDeadlineController.onDispatchStarted(context, attempt)

  fun onDispatchFailure(attemptId: String) = CallAttemptDeadlineController.onDispatchFailure(attemptId)

  fun onOwnedCallAdded(managedCall: ManagedCall) = CallAttemptDeadlineController.onOwnedCallAdded(managedCall)

  fun onOwnedCallConnected(managedCall: ManagedCall) = CallAttemptDeadlineController.onOwnedCallConnected(managedCall)

  fun onUserStop(managedCall: ManagedCall) = CallAttemptDeadlineController.onUserStop(managedCall)

  fun onOwnedCallEnded(managedCall: ManagedCall) = CallAttemptDeadlineController.onOwnedCallEnded(managedCall)

  fun onAmbiguousOwnership() = CallAttemptDeadlineController.onAmbiguousOwnership()

  fun isOwnershipAmbiguous(): Boolean = CallAttemptDeadlineController.isOwnershipAmbiguous()

  fun isAttemptQuarantined(): Boolean = CallAttemptDeadlineController.isAttemptQuarantined()
}
