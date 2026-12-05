export const callLeaseCeilingMs = 60_000;
export const callWindowMs = 120_000;
export const callPresenceTimeoutMs = 90_000;
export const callLeaseRenewalFraction = 0.5;

export interface LeaseExpiryEvaluation {
  readonly valid: boolean;
  readonly reason: 'OK' | 'EXPIRED' | 'CEILING_EXCEEDED';
}

/** Frozen 60-second ceiling: expiry must be in the future and within one ceiling of now. */
export const evaluateLeaseExpiry = (expiresAt: number, now: number): LeaseExpiryEvaluation => {
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) return { valid: false, reason: 'EXPIRED' };
  if (expiresAt - now > callLeaseCeilingMs) return { valid: false, reason: 'CEILING_EXCEEDED' };
  return { valid: true, reason: 'OK' };
};

/** Renewal is due at or before half the TTL so one missed renewal never loses the lease. */
export const leaseRenewalDueAt = (expiresAt: number, acquiredAt: number): number =>
  acquiredAt + Math.floor((expiresAt - acquiredAt) * callLeaseRenewalFraction);

/** Pure renewal schedule across the 120-second call window for a fixed lease TTL. */
export const renewalScheduleForCallWindow = (input: {
  readonly windowStartMs: number;
  readonly leaseTtlMs: number;
}): readonly number[] => {
  if (!Number.isSafeInteger(input.windowStartMs) || !Number.isSafeInteger(input.leaseTtlMs) || input.leaseTtlMs <= 0) {
    return [];
  }
  const interval = Math.max(1, Math.floor(input.leaseTtlMs * callLeaseRenewalFraction));
  const due: number[] = [];
  for (let at = input.windowStartMs + interval; at < input.windowStartMs + callWindowMs; at += interval) {
    due.push(at);
  }
  return due;
};

export interface LeaseSessionEvaluation {
  readonly current: boolean;
  readonly reason: 'OK' | 'STALE_SESSION' | 'SESSION_MISMATCH';
}

/** A session may only renew, release, or use a lease bound to its own generation. */
export const evaluateLeaseSession = (leaseSessionGeneration: number, actorSessionGeneration: number): LeaseSessionEvaluation => {
  if (actorSessionGeneration === leaseSessionGeneration) return { current: true, reason: 'OK' };
  return {
    current: false,
    reason: actorSessionGeneration < leaseSessionGeneration ? 'STALE_SESSION' : 'SESSION_MISMATCH',
  };
};

/** Fenced renew/release match: lease, run, fence generation, and bound session must all agree. */
export const isLeaseFenceMatch = (input: {
  readonly leaseId: string;
  readonly runId: string;
  readonly generation: number;
  readonly sessionGeneration: number;
}, current: {
  readonly leaseId: string;
  readonly runId: string;
  readonly generation: number;
  readonly sessionGeneration: number;
}): boolean =>
  input.leaseId === current.leaseId && input.runId === current.runId
  && input.generation === current.generation && input.sessionGeneration === current.sessionGeneration;
