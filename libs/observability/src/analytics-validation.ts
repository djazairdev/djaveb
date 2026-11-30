import { AnalyticsEventSchema, type AnalyticsEvent } from './analytics-schema.ts';

export type AnalyticsRejectionCode = 'unsafe_data' | 'invalid_event';

export type AnalyticsValidationResult =
  | Readonly<{ accepted: true; event: AnalyticsEvent }>
  | Readonly<{ accepted: false; code: AnalyticsRejectionCode }>;

const sensitiveKeyPattern = /(?:address|audio|contact|credential|email|imei|location|name|note|otp|password|phone|prompt|raw|recording|secret|sms|text|token|transcript)/i;
const sensitiveValuePattern = /(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+|00)?\d(?:[\s().-]*\d){6,}|audio|transcript|recording|patient|destination)/i;
const safeStructuredKeys = new Set([
  'eventId',
  'eventName',
  'occurredAt',
  'installationId',
  'anonymousId',
  'sessionId',
  'runId',
  'trialId',
  'attemptId',
  'schemaVersion',
  'source',
  'environment',
  'mode',
  'templateId',
  'templateVersion',
  'appVersion',
  'locale',
  'operatingSystem',
  'state',
  'status',
  'reasonCode',
  'step',
  'elapsed',
  'location',
  'consentState',
  'capability',
  'result',
  'technicalStatus',
  'duration',
  'category',
  'rating',
  'success',
  'valid',
  'remainingAllowance',
  'businessSector',
  'desiredWorkflow',
  'dailyCallRange',
  'dedicatedDevice',
  'type',
  'properties',
]);

const containsSensitiveData = (value: unknown, depth = 0, visited = new WeakSet<object>()): boolean => {
  if (depth > 8) return true;
  if (typeof value === 'string') return sensitiveValuePattern.test(value);
  if (Array.isArray(value)) return value.some((item) => containsSensitiveData(item, depth + 1, visited));
  if (typeof value !== 'object' || value === null) return false;
  if (visited.has(value)) return true;
  visited.add(value);
  try {
    return Object.entries(value).some(([key, item]) => {
      if (!safeStructuredKeys.has(key) && (sensitiveKeyPattern.test(key) || sensitiveValuePattern.test(key))) return true;
      if (typeof item === 'string') {
        return !safeStructuredKeys.has(key) && sensitiveValuePattern.test(item);
      }
      return containsSensitiveData(item, depth + 1, visited);
    });
  } catch {
    return true;
  }
};

export const validateAnalyticsEvent = (input: unknown): AnalyticsValidationResult => {
  if (containsSensitiveData(input)) return { accepted: false, code: 'unsafe_data' };
  const parsed = AnalyticsEventSchema.safeParse(input);
  if (!parsed.success) return { accepted: false, code: 'invalid_event' };
  return { accepted: true, event: parsed.data };
};

export const isLocalDevelopmentEvent = (event: AnalyticsEvent): boolean => (
  event.source === 'mobile'
  && event.environment === 'development'
  && (event.mode === 'simulation' || event.mode === 'not_applicable')
);
