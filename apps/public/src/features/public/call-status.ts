import { useEffect, useReducer, useRef } from 'react';

import type { PulseOrbState } from './components/PulseOrb.tsx';
import type {
  ActiveVerification,
  CallStatusEvent,
  CallStatusPollState,
  CallStatusReport,
  CallStatusState,
  CallStatusView,
} from './types.ts';

export const CALL_STATUS_POLL_INTERVAL_MS = 2000;

export const CALL_STATUS_MAX_POLL_DELAY_MS = 15000;

/**
 * Reports whether live demo call-status reads are available.
 * The backend call-status contract and typed client methods own the live
 * path; until they land the release UI must render the honest unavailable
 * state and never synthesize call states.
 */
export const callStatusServiceStatus = (): 'unavailable' => 'unavailable';

/**
 * Returns the initial poll state for a reader that may not exist yet.
 */
export const initialCallStatusPoll = (hasReader: boolean): CallStatusPollState => ({
  phase: hasReader ? 'loading' : 'unavailable',
  report: null,
  receivedAtMs: null,
  consecutiveFailures: 0,
});

/**
 * Advances the status-read machine. Terminal reports stay sticky so a late
 * response can never move a finished call backwards, transient errors keep
 * the last report visible as stale instead of inventing a new state, and
 * reset returns to loading so a recovered reader or a new call never
 * inherits a stale phase or report.
 */
export const reduceCallStatusPoll = (state: CallStatusPollState, event: CallStatusEvent): CallStatusPollState => {
  if (event.type === 'unavailable') {
    return { phase: 'unavailable', report: null, receivedAtMs: null, consecutiveFailures: 0 };
  }
  if (event.type === 'reset') {
    return { phase: 'loading', report: null, receivedAtMs: null, consecutiveFailures: 0 };
  }
  if (state.phase === 'unavailable') return state;
  const terminal = state.report !== null && (state.report.state === 'completed' || state.report.state === 'failed');
  if (event.type === 'fetching') {
    return state.report === null ? { ...state, phase: 'loading' } : state;
  }
  if (event.type === 'report') {
    if (terminal) return state;
    return { phase: 'live', report: event.report, receivedAtMs: event.receivedAtMs, consecutiveFailures: 0 };
  }
  if (terminal) return state;
  return {
    ...state,
    phase: state.report === null ? 'loading' : 'stale',
    consecutiveFailures: state.consecutiveFailures + 1,
  };
};

const orbByCallState: Record<CallStatusState, PulseOrbState> = {
  queued: 'idle',
  dialing: 'connecting',
  ringing: 'connecting',
  connected: 'listening',
  completed: 'disabled',
  failed: 'disabled',
};

/**
 * Maps a call state to the decorative orb state driven by the same
 * API-reported state as the status text: quiet rings while queued, a soft
 * pulse while dialing or ringing, a steady glow while connected, and a
 * static indicator for terminal, loading, and unavailable phases.
 */
export const callStateOrbState = (callState: CallStatusState, phase: CallStatusPollState['phase']): PulseOrbState => {
  if (phase === 'loading') return 'connecting';
  if (phase === 'unavailable') return 'disabled';
  return orbByCallState[callState];
};

/**
 * Derives whole elapsed seconds from the server connected timestamp,
 * reconciled against the client clock. Returns null when the server never
 * reported a connection, so the UI shows no duration instead of a zero one.
 */
export const callElapsedSeconds = (report: CallStatusReport, receivedAtMs: number, nowMs: number): number | null => {
  if (report.connectedAtMs === null) return null;
  const endMs = report.endedAtMs ?? (report.serverNowMs + (nowMs - receivedAtMs));
  return Math.max(0, Math.floor((endMs - report.connectedAtMs) / 1000));
};

/**
 * Reports whether the request-bound verification grant has expired on the
 * server clock, estimated from the last server timestamp the UI received.
 */
export const callGrantExpired = (
  lastServerNowMs: number,
  lastReceivedAtMs: number,
  nowMs: number,
  grantExpiresAtMs: number,
): boolean => lastServerNowMs + (nowMs - lastReceivedAtMs) > grantExpiresAtMs;

/**
 * Derives the call-step view from API-reported data only. Without a status
 * report the only rendered state is the queued fact from the verified
 * handoff; every other state requires a live or stale server report.
 */
export const describeCallStatus = (input: {
  snapshot: ActiveVerification['snapshot'];
  snapshotReceivedAtMs: number;
  poll: CallStatusPollState;
  nowMs: number;
  cancelRequested: boolean;
}): CallStatusView => {
  const report = input.poll.report;
  const receivedAtMs = input.poll.receivedAtMs;
  const grantExpired = report !== null && receivedAtMs !== null
    ? callGrantExpired(report.serverNowMs, receivedAtMs, input.nowMs, input.snapshot.grantExpiresAtMs)
    : callGrantExpired(input.snapshot.serverNowMs, input.snapshotReceivedAtMs, input.nowMs, input.snapshot.grantExpiresAtMs);
  const callState = report?.state ?? 'queued';
  const isTerminal = report !== null && (report.state === 'completed' || report.state === 'failed');
  const elapsed = report !== null && receivedAtMs !== null
    ? callElapsedSeconds(report, receivedAtMs, input.nowMs)
    : null;
  return {
    phase: input.poll.phase,
    callState,
    orbState: callStateOrbState(callState, input.poll.phase),
    elapsedSeconds: isTerminal ? null : elapsed,
    finalDurationSeconds: isTerminal ? elapsed : null,
    canCancel: !grantExpired
      && !isTerminal
      && !input.cancelRequested
      && input.poll.phase === 'live'
      && (report?.cancelOffered ?? false),
    cancelPending: input.cancelRequested && !isTerminal && !grantExpired,
    isTerminal,
    completedSuccessfully: isTerminal && callState === 'completed',
    grantExpired,
  };
};

/**
 * Returns the delay before the next status read with bounded exponential
 * backoff, so transient failures retry without hammering the API.
 */
export const callPollDelayMs = (consecutiveFailures: number): number =>
  Math.min(CALL_STATUS_POLL_INTERVAL_MS * 2 ** Math.max(0, consecutiveFailures), CALL_STATUS_MAX_POLL_DELAY_MS);

/**
 * Formats whole seconds as a minutes-colon-seconds duration.
 */
export const formatCallDuration = (totalSeconds: number): string => {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(clamped / 60)}:${String(clamped % 60).padStart(2, '0')}`;
};

export interface CallStatusReader {
  read: (input: { callId: string; grant: string; signal: AbortSignal }) => Promise<CallStatusReport>;
}

/**
 * Polls call status through an injected status-only reader bound to the
 * verification grant, so one request can never read another visitor's
 * call. Reads never create, confirm, or replay a call request; polling
 * stops on a terminal report, an expired grant, or unmount, and transient
 * failures retry with backoff. A null reader reports the honest
 * unavailable state.
 */
export const useCallStatusPoll = (
  reader: CallStatusReader | null,
  verification: ActiveVerification | null,
): CallStatusPollState => {
  const [poll, dispatch] = useReducer(reduceCallStatusPoll, initialCallStatusPoll(reader !== null));
  const pollingCallIdRef = useRef<string | null>(null);

  useEffect(() => {
    const snapshot = verification !== null && verification.snapshot.status === 'verified'
      ? verification.snapshot
      : null;
    const handoff = snapshot === null ? null : snapshot.callHandoff;
    const callId = handoff !== null && handoff.status === 'call_queued' ? handoff.callId : null;
    if (
      reader === null
      || verification === null
      || snapshot === null
      || callId === null
      || callStatusServiceStatus() === 'unavailable'
    ) {
      pollingCallIdRef.current = null;
      dispatch({ type: 'unavailable' });
      return;
    }
    if (pollingCallIdRef.current !== callId) {
      pollingCallIdRef.current = callId;
      dispatch({ type: 'reset' });
    }
    const grant = verification.grant;
    const grantExpiresAtMs = snapshot.grantExpiresAtMs;
    let stopped = false;
    let failures = 0;
    let lastServerNowMs = snapshot.serverNowMs;
    let lastReceivedAtMs = verification.receivedAtMs;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = (): boolean =>
      callGrantExpired(lastServerNowMs, lastReceivedAtMs, Date.now(), grantExpiresAtMs);
    const schedule = (delayMs: number): void => {
      if (stopped) return;
      timer = setTimeout(() => {
        void tick();
      }, delayMs);
    };
    const tick = async (): Promise<void> => {
      if (stopped || expired()) return;
      dispatch({ type: 'fetching' });
      try {
        const report = await reader.read({ callId, grant, signal: controller.signal });
        if (stopped) return;
        failures = 0;
        lastServerNowMs = report.serverNowMs;
        lastReceivedAtMs = Date.now();
        dispatch({ type: 'report', report, receivedAtMs: lastReceivedAtMs });
        if (report.state === 'completed' || report.state === 'failed') return;
        if (expired()) return;
        schedule(CALL_STATUS_POLL_INTERVAL_MS);
      } catch {
        if (stopped || controller.signal.aborted) return;
        failures += 1;
        dispatch({ type: 'transient-error' });
        if (expired()) return;
        schedule(callPollDelayMs(failures));
      }
    };
    void tick();
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [reader, verification]);

  return poll;
};
