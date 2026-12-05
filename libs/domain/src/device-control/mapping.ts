import type { CallDeviceState } from './schemas.ts';

export type ServerCallAttemptStatus =
  | 'reserved'
  | 'dial_requested'
  | 'dialing'
  | 'connected'
  | 'ended'
  | 'unknown';

export type ServerQuotaAttemptStatus =
  | 'reserved'
  | 'dispatched'
  | 'connected'
  | 'unknown'
  | 'settled'
  | 'overrun'
  | 'released';

export interface ServerAttemptOpinion {
  readonly attempt: ServerCallAttemptStatus;
  readonly quota: ServerQuotaAttemptStatus;
}

const deviceStateOpinions: Readonly<Record<CallDeviceState, ServerAttemptOpinion>> = {
  idle: { attempt: 'reserved', quota: 'reserved' },
  dialing: { attempt: 'dialing', quota: 'dispatched' },
  ringing: { attempt: 'dialing', quota: 'dispatched' },
  answered: { attempt: 'connected', quota: 'connected' },
  busy: { attempt: 'ended', quota: 'unknown' },
  unanswered: { attempt: 'ended', quota: 'unknown' },
  failed: { attempt: 'ended', quota: 'unknown' },
  terminating: { attempt: 'connected', quota: 'connected' },
  ended: { attempt: 'ended', quota: 'unknown' },
  cleanup_confirmed: { attempt: 'ended', quota: 'unknown' },
  cleanup_unconfirmed: { attempt: 'unknown', quota: 'unknown' },
  ambiguous: { attempt: 'unknown', quota: 'unknown' },
  quarantined: { attempt: 'unknown', quota: 'unknown' },
};

/** Server opinion over observed device states; ended keeps quota unknown until reconciled with evidence. */
export const mapDeviceStateToAttemptStatus = (state: CallDeviceState): ServerAttemptOpinion =>
  deviceStateOpinions[state];
