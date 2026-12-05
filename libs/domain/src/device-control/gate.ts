export type CallDispatchDenialReason =
  | 'CALL_DISPATCH_DISABLED'
  | 'STALE_SESSION'
  | 'DEVICE_OFFLINE'
  | 'DEVICE_QUARANTINED'
  | 'DEVICE_NOT_READY'
  | 'QUOTA_RESERVATION_MISSING'
  | 'LEASE_MISSING_OR_STALE';

export interface CallDispatchGateInput {
  readonly sessionCurrent: boolean;
  readonly presenceFresh: boolean;
  readonly quarantined: boolean;
  readonly ready: boolean;
  readonly quotaReserved: boolean;
  readonly leaseValid: boolean;
}

export interface CallDispatchDenial {
  readonly allowed: false;
  readonly reason: CallDispatchDenialReason;
}

/** Triple gate over readiness, quota reservation, and fenced lease; dispatch stays disabled. */
export const evaluateCallDispatchGate = (input: CallDispatchGateInput): CallDispatchDenial => {
  if (!input.presenceFresh) return { allowed: false, reason: 'DEVICE_OFFLINE' };
  if (!input.sessionCurrent) return { allowed: false, reason: 'STALE_SESSION' };
  if (input.quarantined) return { allowed: false, reason: 'DEVICE_QUARANTINED' };
  if (!input.ready) return { allowed: false, reason: 'DEVICE_NOT_READY' };
  if (!input.quotaReserved) return { allowed: false, reason: 'QUOTA_RESERVATION_MISSING' };
  if (!input.leaseValid) return { allowed: false, reason: 'LEASE_MISSING_OR_STALE' };
  return { allowed: false, reason: 'CALL_DISPATCH_DISABLED' };
};
