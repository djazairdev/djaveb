import type { CallDeviceState } from './schemas.ts';

type CallTransitionTable = Readonly<Record<CallDeviceState, readonly CallDeviceState[]>>;

export const callLifecycleTransitions: CallTransitionTable = {
  idle: ['dialing', 'failed'],
  dialing: ['ringing', 'busy', 'unanswered', 'failed', 'ambiguous'],
  ringing: ['answered', 'busy', 'unanswered', 'failed', 'ambiguous'],
  answered: ['terminating'],
  busy: ['cleanup_confirmed', 'cleanup_unconfirmed'],
  unanswered: ['cleanup_confirmed', 'cleanup_unconfirmed'],
  failed: ['cleanup_confirmed', 'cleanup_unconfirmed'],
  terminating: ['ended', 'cleanup_unconfirmed', 'ambiguous'],
  ended: ['cleanup_confirmed', 'cleanup_unconfirmed'],
  ambiguous: ['cleanup_confirmed', 'cleanup_unconfirmed', 'quarantined'],
  cleanup_unconfirmed: ['quarantined', 'cleanup_confirmed'],
  quarantined: [],
  cleanup_confirmed: [],
};

/** Frozen v1 device-observed transition check; quarantined and cleanup_confirmed are device-terminal. */
export const isAllowedCallTransition = (fromState: CallDeviceState, toState: CallDeviceState): boolean =>
  callLifecycleTransitions[fromState].includes(toState);

export const callTerminalEvidenceStates: readonly CallDeviceState[] = [
  'cleanup_confirmed', 'cleanup_unconfirmed', 'ambiguous', 'quarantined',
];

/** Late terminal evidence is accepted with an older lease generation; freshness gates commands, not evidence. */
export const isTerminalCallEvidence = (state: CallDeviceState): boolean =>
  callTerminalEvidenceStates.includes(state);

/** Reconciling evidence that clears device quarantine once observed. */
export const isCallCleanupEvidence = (state: CallDeviceState): boolean => state === 'cleanup_confirmed';

/** Quarantine-setting evidence: cleanup could not be confirmed or the outcome is unknown. */
export const isCallQuarantineEvidence = (state: CallDeviceState): boolean =>
  state === 'cleanup_unconfirmed' || state === 'ambiguous' || state === 'quarantined';
