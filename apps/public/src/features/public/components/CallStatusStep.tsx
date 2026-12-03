import { translate, type Locale } from '@djaveb/i18n';
import { useEffect, useRef, useState } from 'react';
import { isolateLtr } from '../api.ts';
import { describeCallStatus, formatCallDuration } from '../call-status.ts';
import { useNowMs } from '../hooks.ts';
import type { CallStatusPollState, CallStatusState, VerifiedDemoSnapshot } from '../types.ts';
import { PulseOrb } from './PulseOrb';

const stateKeys: Record<
  CallStatusState,
  | 'landingVerifyCallStateQueued'
  | 'landingVerifyCallStateDialing'
  | 'landingVerifyCallStateRinging'
  | 'landingVerifyCallStateConnected'
  | 'landingVerifyCallStateCompleted'
  | 'landingVerifyCallStateFailed'
> = {
  queued: 'landingVerifyCallStateQueued',
  dialing: 'landingVerifyCallStateDialing',
  ringing: 'landingVerifyCallStateRinging',
  connected: 'landingVerifyCallStateConnected',
  completed: 'landingVerifyCallStateCompleted',
  failed: 'landingVerifyCallStateFailed',
};

export const CallStatusStep = ({
  locale,
  snapshot,
  snapshotReceivedAtMs,
  read,
  onCompleted,
  onRestart,
  onClose,
}: {
  locale: Locale;
  snapshot: VerifiedDemoSnapshot;
  snapshotReceivedAtMs: number;
  read: CallStatusPollState;
  onCompleted: () => void;
  onRestart: () => void;
  onClose: () => void;
}) => {
  const nowMs = useNowMs();
  const [cancelRequested, setCancelRequested] = useState(false);
  const completedRef = useRef(false);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const view = describeCallStatus({ snapshot, snapshotReceivedAtMs, poll: read, nowMs, cancelRequested });

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (view.completedSuccessfully && !completedRef.current) {
      completedRef.current = true;
      onCompleted();
    }
  }, [view.completedSuccessfully, onCompleted]);

  if (view.grantExpired) {
    return (
      <div>
        <h3 ref={titleRef} tabIndex={-1} className="text-lg font-bold text-emerald-950 focus:outline-none">
          {translate(locale, 'landingVerifyCallLiveTitle')}
        </h3>
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2.5">
          <p className="text-xs leading-relaxed font-medium text-red-800">
            {translate(locale, 'landingVerifySessionExpired')}
          </p>
        </div>
        <button
          type="button"
          onClick={onRestart}
          className="mt-4 rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {translate(locale, 'landingVerifyCancel')}
        </button>
      </div>
    );
  }

  return (
    <div data-testid="call-status">
      <h3 ref={titleRef} tabIndex={-1} className="text-lg font-bold text-emerald-950 focus:outline-none">
        {translate(locale, 'landingVerifyCallLiveTitle')}
      </h3>
      <div data-testid="call-status-orb" className="mt-3 flex justify-center">
        <PulseOrb state={view.orbState} size={120} colorFrom="#176b49" colorTo="#047857" />
      </div>
      <p role="status" data-testid="call-status-text" className="mt-3 text-center text-sm font-semibold text-emerald-950">
        {translate(locale, stateKeys[view.callState])}
      </p>
      {view.elapsedSeconds === null ? null : (
        <p role="status" className="mt-1 text-center text-xs text-emerald-950/70">
          {translate(locale, 'landingVerifyCallElapsed', { duration: isolateLtr(formatCallDuration(view.elapsedSeconds)) })}
        </p>
      )}
      {view.finalDurationSeconds === null ? null : (
        <p role="status" className="mt-1 text-center text-xs text-emerald-950/70">
          {translate(locale, 'landingVerifyCallFinalDuration', { duration: isolateLtr(formatCallDuration(view.finalDurationSeconds)) })}
        </p>
      )}
      {view.phase === 'loading' ? (
        <p role="status" className="mt-2 text-center text-xs font-medium text-emerald-900">
          {translate(locale, 'landingVerifyCallLoading')}
        </p>
      ) : null}
      {view.phase === 'stale' ? (
        <p role="status" className="mt-2 text-center text-xs font-medium text-amber-900">
          {translate(locale, 'landingVerifyCallStale')}
        </p>
      ) : null}
      {view.phase === 'unavailable' ? (
        <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-50 px-3 py-2.5">
          <p className="text-xs font-bold text-amber-900">{translate(locale, 'landingVerifyCallStatusUnavailableTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-amber-900/80">
            {translate(locale, 'landingVerifyCallStatusUnavailableBody')}
          </p>
        </div>
      ) : null}
      {view.isTerminal && view.callState === 'failed' ? (
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2.5">
          <p className="text-xs leading-relaxed font-medium text-red-800">
            {translate(locale, 'landingVerifyCallFailedRecovery')}
          </p>
        </div>
      ) : null}
      {view.cancelPending ? (
        <p role="status" data-testid="call-cancel-pending" className="mt-3 text-center text-xs font-medium text-emerald-900">
          {translate(locale, 'landingVerifyCallCancelPending')}
        </p>
      ) : null}
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        {view.canCancel || view.cancelPending ? (
          <button
            type="button"
            onClick={() => {
              setCancelRequested(true);
            }}
            disabled={!view.canCancel}
            data-testid="call-cancel"
            className="rounded-md border border-red-700/40 px-4 py-2.5 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {translate(locale, 'landingVerifyCallCancel')}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          data-testid="call-status-close"
          className="rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {translate(locale, 'landingVerifyClose')}
        </button>
      </div>
    </div>
  );
};
