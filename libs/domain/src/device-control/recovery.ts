import type { CallAckOutcome } from './schemas.ts';

export type CallAmbiguitySituation =
  | 'lost_ack_after_possible_action'
  | 'crash_after_claim'
  | 'end_cleanup_unconfirmed'
  | 'renew_heartbeat_readiness_lost_in_call'
  | 'dial_expired_no_ack'
  | 'conflicting_duplicate';

export interface CallAmbiguityDecision {
  readonly retainReservation: true;
  readonly redialAllowed: false;
  readonly quarantine: boolean;
  readonly requestLocalStop: boolean;
}

const ambiguityDecisions: Readonly<Record<CallAmbiguitySituation, CallAmbiguityDecision>> = {
  lost_ack_after_possible_action: {
    retainReservation: true, redialAllowed: false, quarantine: true, requestLocalStop: false,
  },
  crash_after_claim: {
    retainReservation: true, redialAllowed: false, quarantine: true, requestLocalStop: true,
  },
  end_cleanup_unconfirmed: {
    retainReservation: true, redialAllowed: false, quarantine: true, requestLocalStop: false,
  },
  renew_heartbeat_readiness_lost_in_call: {
    retainReservation: true, redialAllowed: false, quarantine: true, requestLocalStop: true,
  },
  dial_expired_no_ack: {
    retainReservation: true, redialAllowed: false, quarantine: false, requestLocalStop: false,
  },
  conflicting_duplicate: {
    retainReservation: true, redialAllowed: false, quarantine: false, requestLocalStop: false,
  },
};

/** Frozen §6 table: every uncertain path retains the reservation and never redials the command. */
export const evaluateCallAmbiguity = (situation: CallAmbiguitySituation): CallAmbiguityDecision =>
  ambiguityDecisions[situation];

/** Only positive no-action evidence may release a reservation; ambiguity and acceptance always retain. */
export const mayReleaseReservation = (outcome: CallAckOutcome): boolean =>
  outcome === 'rejected_before_action';

export type ReconnectCommandAction = 'retain_terminal' | 'mark_unknown_quarantine';

export interface ReconnectCommandEvaluation {
  readonly terminal: boolean;
  readonly rejected: boolean;
  readonly sessionGeneration: number;
  readonly currentSessionGeneration: number;
}

/** Reconnect reconciliation never resumes a command; stale in-flight work is retained as unknown. */
export const evaluateReconnectCommand = (input: ReconnectCommandEvaluation): {
  readonly action: ReconnectCommandAction;
  readonly resume: false;
} => {
  if (input.terminal || input.rejected) return { action: 'retain_terminal', resume: false };
  if (input.sessionGeneration !== input.currentSessionGeneration) {
    return { action: 'mark_unknown_quarantine', resume: false };
  }
  return { action: 'retain_terminal', resume: false };
};

export type SideCertainty = 'certain_released' | 'certain_active' | 'uncertain';

export interface CrossSystemReconciliation {
  readonly releaseReservation: boolean;
  readonly releaseLease: boolean;
}

/** Conservative D1/DO reconciliation: each side releases only on its own certain evidence, never atomically. */
export const reconcileReservationAndLease = (input: {
  readonly reservation: SideCertainty;
  readonly lease: SideCertainty;
}): CrossSystemReconciliation => ({
  releaseReservation: input.reservation === 'certain_released',
  releaseLease: input.lease === 'certain_released',
});
