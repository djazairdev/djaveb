import type {
  DemoVerificationConfirmRequest,
  DemoVerificationCreateRequest,
  DemoVerificationResendRequest,
  DemoVerificationSnapshot,
} from '@djaveb/api-client';
import type { Locale } from '@djaveb/i18n';
import type { PulseOrbState } from './components/PulseOrb.tsx';

export type VerificationCallType = DemoVerificationCreateRequest['callType'];

export type VerificationCallLanguage = DemoVerificationCreateRequest['callLanguage'];

export type VerificationStepId = 'confirm' | 'code' | 'call' | 'feedback';

export type TurnstileStatus = 'unavailable' | 'loading' | 'ready' | 'verified' | 'expired' | 'error';

export type TurnstileEvent =
  | 'start'
  | 'loaded'
  | 'failed'
  | 'verified'
  | 'expired'
  | 'errored'
  | 'reset'
  | 'retry';

export type TurnstileToken = string;

export interface VerificationDraft {
  callType: VerificationCallType;
  callLanguage: VerificationCallLanguage;
  phone: string;
  consent: boolean;
}

export interface VerificationSubmissionReady {
  status: 'ready';
  request: DemoVerificationCreateRequest;
  turnstileToken: TurnstileToken;
}

export interface VerificationSubmissionBlocked {
  status: 'blocked';
  phoneIssue: boolean;
  consentIssue: boolean;
  turnstileIssue: boolean;
  normalizedPhone: string | null;
}

export type VerificationSubmission = VerificationSubmissionReady | VerificationSubmissionBlocked;

export interface VerificationModalPrefill {
  locale: Locale;
  callType: VerificationCallType;
  callLanguage: VerificationCallLanguage;
  phone: string;
}

export interface OtpCodeState {
  digits: string;
}

export type OtpCodeEvent = { type: 'change'; value: string } | { type: 'clear' };

export interface VerificationIntent {
  fingerprint: string;
  key: string;
}

export type VerificationIntentKind = 'confirm' | 'resend' | 'invalidate';

export interface ActiveVerification {
  phone: string;
  verificationId: string;
  grant: string;
  snapshot: DemoVerificationSnapshot;
  receivedAtMs: number;
  confirmIntent: VerificationIntent | null;
  resendIntent: VerificationIntent | null;
  invalidateIntent: VerificationIntent | null;
}

export interface PendingVerificationInvalidation {
  verificationId: string;
  phone: string;
  intent: VerificationIntent;
}

export type VerificationDeliveryState = 'pending' | 'sent' | 'failed' | 'expired' | 'ambiguous';

export interface VerificationCodeView {
  status: DemoVerificationSnapshot['status'];
  delivery: VerificationDeliveryState | null;
  challengeVersion: number | null;
  attemptsRemaining: number | null;
  codeExpired: boolean;
  grantExpired: boolean;
  resendInSeconds: number | null;
  canResendNow: boolean;
}

export interface ConfirmCodeSubmission {
  body: DemoVerificationConfirmRequest;
  intent: VerificationIntent;
}

export interface ResendCodeSubmission {
  body: DemoVerificationResendRequest;
  intent: VerificationIntent;
}

export type VerifiedDemoSnapshot = Extract<DemoVerificationSnapshot, { status: 'verified' }>;

export type UnavailableCallHandoff = Extract<VerifiedDemoSnapshot['callHandoff'], { status: 'call_unavailable' }>;

export type CallStatusState = 'queued' | 'dialing' | 'ringing' | 'connected' | 'completed' | 'failed';

export interface CallStatusReport {
  state: CallStatusState;
  serverNowMs: number;
  connectedAtMs: number | null;
  endedAtMs: number | null;
  cancelOffered: boolean;
}


export type CallStatusPhase = 'loading' | 'live' | 'stale' | 'unavailable';

export interface CallStatusPollState {
  phase: CallStatusPhase;
  report: CallStatusReport | null;
  receivedAtMs: number | null;
  consecutiveFailures: number;
}

export type CallStatusEvent =
  | { type: 'unavailable' }
  | { type: 'reset' }
  | { type: 'fetching' }
  | { type: 'report'; report: CallStatusReport; receivedAtMs: number }
  | { type: 'transient-error' };

export interface CallStatusView {
  phase: CallStatusPhase;
  callState: CallStatusState;
  orbState: PulseOrbState;
  elapsedSeconds: number | null;
  finalDurationSeconds: number | null;
  canCancel: boolean;
  cancelPending: boolean;
  isTerminal: boolean;
  completedSuccessfully: boolean;
  grantExpired: boolean;
}
