import { isAllowedCallTransition, isTerminalCallEvidence } from './transitions.ts';
import type { CallAckOutcome, CallDeviceState, CallReportAckReason } from './schemas.ts';

export interface RecordedCallCommand {
  readonly commandId: string;
  readonly runId: string;
  readonly leaseId: string;
  readonly leaseGeneration: number;
  readonly state: CallDeviceState;
  readonly lastTransition: { readonly fromState: CallDeviceState; readonly toState: CallDeviceState } | null;
  readonly history: readonly { readonly fromState: CallDeviceState; readonly toState: CallDeviceState }[];
  readonly outcome: CallAckOutcome | null;
  readonly observedState: CallDeviceState | null;
  readonly rejected: boolean;
  readonly terminal: boolean;
}

export interface CallReportDecision {
  readonly recorded: boolean;
  readonly reason: CallReportAckReason;
}

export interface CallAckEvaluation {
  readonly command: RecordedCallCommand | null;
  readonly runId: string;
  readonly leaseId: string;
  readonly leaseGeneration: number;
  readonly sessionGeneration: number;
  readonly currentSessionGeneration: number;
  readonly outcome: CallAckOutcome;
  readonly observedState: CallDeviceState;
}

export interface CallLifecycleEvaluation {
  readonly command: RecordedCallCommand | null;
  readonly runId: string;
  readonly leaseId: string;
  readonly leaseGeneration: number;
  readonly sessionGeneration: number;
  readonly currentSessionGeneration: number;
  readonly fromState: CallDeviceState;
  readonly toState: CallDeviceState;
}

const ok: CallReportDecision = { recorded: true, reason: 'OK' };

const rejected = (reason: CallReportAckReason): CallReportDecision => ({ recorded: false, reason });

/** Shared §5 bindings: known command, scope match, current session, lease freshness with late-evidence grace. */
export const evaluateCallReportBindings = (input: {
  readonly command: RecordedCallCommand | null;
  readonly runId: string;
  readonly leaseId: string;
  readonly leaseGeneration: number;
  readonly sessionGeneration: number;
  readonly currentSessionGeneration: number;
  readonly terminalEvidence: boolean;
}): CallReportDecision | null => {
  if (input.command === null) return rejected('UNKNOWN_COMMAND');
  if (input.command.runId !== input.runId || input.command.leaseId !== input.leaseId) return rejected('SCOPE_MISMATCH');
  if (input.sessionGeneration !== input.currentSessionGeneration) return rejected('STALE_SESSION');
  if (input.leaseGeneration !== input.command.leaseGeneration
    && !(input.terminalEvidence && input.leaseGeneration < input.command.leaseGeneration)) {
    return rejected('STALE_LEASE');
  }
  return null;
};

/** §5 ack semantics: first outcome records, duplicates re-ack, no-action claims after action conflict. */
export const evaluateCallAck = (input: CallAckEvaluation): CallReportDecision => {
  const bindings = evaluateCallReportBindings({
    ...input,
    terminalEvidence: input.outcome === 'rejected_before_action' || input.outcome === 'ambiguous',
  });
  if (bindings !== null || input.command === null) return bindings ?? rejected('UNKNOWN_COMMAND');
  if (input.command.outcome !== null) {
    return input.command.outcome === input.outcome && input.command.observedState === input.observedState
      ? ok
      : rejected('CONFLICT');
  }
  if (input.outcome === 'rejected_before_action'
    && (input.command.terminal || input.command.history.length > 0)) {
    return rejected('CONFLICT');
  }
  return ok;
};

/** §4/§5 lifecycle semantics: table validity, duplicate re-ack, terminal conflict retention, cleanup reconciliation. */
export const evaluateCallLifecycle = (input: CallLifecycleEvaluation): CallReportDecision => {
  const bindings = evaluateCallReportBindings({ ...input, terminalEvidence: isTerminalCallEvidence(input.toState) });
  if (bindings !== null || input.command === null) return bindings ?? rejected('UNKNOWN_COMMAND');
  const last = input.command.lastTransition;
  if (last !== null && last.fromState === input.fromState && last.toState === input.toState) return ok;
  if (input.command.rejected) return rejected('CONFLICT');
  if (input.toState === 'cleanup_confirmed') return ok;
  if (input.command.terminal) return rejected('CONFLICT');
  if (input.command.history.some((entry) => entry.fromState === input.fromState && entry.toState === input.toState)) {
    return ok;
  }
  if (input.fromState !== input.command.state) return rejected('INVALID_TRANSITION');
  return isAllowedCallTransition(input.fromState, input.toState) ? ok : rejected('INVALID_TRANSITION');
};
