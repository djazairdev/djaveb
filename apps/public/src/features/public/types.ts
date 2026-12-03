import type {
  DemoVerificationCreateRequest,
} from '@djaveb/api-client';
import type { Locale } from '@djaveb/i18n';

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


