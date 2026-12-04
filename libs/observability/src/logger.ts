export type LogLevel = 'info' | 'warn' | 'error';
export interface LogFieldObject { readonly [key: string]: LogFieldValue }
export type LogFieldValue = string | number | boolean | null | Error | readonly LogFieldValue[] | LogFieldObject;
export type LogFields = Readonly<Record<string, LogFieldValue>>;
export type LogRecord = Readonly<{
  level: LogLevel;
  event: string;
  timestamp: string;
  fields: Readonly<Record<string, string | number | boolean | null | readonly unknown[] | Readonly<Record<string, unknown>>>>;
}>;

export type LogSink = (record: LogRecord) => void;

const sensitiveFieldName = /(?:api.?key|authorization|cookie|credential|email|otp|password|phone|msisdn|destination|recipient|caller|subscriber|secret|token|turnstile|audio|transcript|prompt|response|payload|body|conversation|content|message|utterance|speech|recording|media)/i;
const approvedEvents = new Set([
  'api_readiness_check_failed',
  'api_request_failed',
  'dashboard_session_read_failed',
  'mobile.onboarding_analytics_failed',
  'mobile.onboarding_analytics_rejected',
  'mobile.gateway_api_rejected',
  'mobile.gateway_api_transport_failed',
  'mobile.gateway_operation_blocked',
  'mobile.gateway_operation_failed',
  'mobile.startup_analytics_failed',
  'mobile.startup_analytics_rejected',
  'mobile.startup_analytics_unavailable',
  'workflow_outbox_publish_failed',
  'workflow_outbox_publish_unavailable',
  'workflow_outbox_reconciliation_incomplete',
  'workflow_queue_message_failed',
]);
const approvedMetadata = new Map([
  ['code', new Set(['event_too_large', 'installation_mismatch', 'invalid_event', 'not_local_debug', 'queue_full', 'storage_error', 'unsafe_data'])],
  ['errorName', new Set(['AbortError', 'ApiClientError', 'Error', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'UnknownError', 'URIError', 'ZodError', 'unknown'])],
  ['mimeKind', new Set(['html', 'json', 'missing', 'other'])],
  ['eventName', new Set(['app_first_opened', 'app_session_started', 'onboarding_started'])],
  ['name', new Set(['Error', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'UnknownError', 'URIError'])],
  ['operation', new Set(['enrollment', 'forget', 'permissions', 'refresh', 'start', 'stop'])],
  ['redirect', new Set(['no', 'yes'])],
  ['reason', new Set(['credential_storage_failed', 'installation_id_unavailable', 'permission_request_denied', 'queue_binding_missing', 'secure_store_unavailable'])],
]);
const approvedFieldNames = new Set([
  'apiStatus',
  'code',
  'count',
  'deferred',
  'errorName',
  'eventName',
  'exception',
  'exhausted',
  'metadata',
  'mimeKind',
  'name',
  'organizationId',
  'operation',
  'published',
  'redirect',
  'reason',
  'status',
]);
const approvedNumericRanges = new Map([
  ['apiStatus', { minimum: 100, maximum: 599 }],
  ['count', { minimum: 0, maximum: 50 }],
  ['deferred', { minimum: 0, maximum: 50 }],
  ['exhausted', { minimum: 0, maximum: 50 }],
  ['published', { minimum: 0, maximum: 50 }],
]);
const safeIdentifierFieldName = /^(?:organizationId)$/;
const phoneLikeValue = /(?<![A-Za-z0-9])\+?\d[\d\s().-]{5,}\d(?![A-Za-z0-9])/g;
const emailLikeValue = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const secretLikeValue = /\b(?:sk-[A-Za-z0-9_-]{12,}|Bearer\s+\S+|gh[pousr]_[A-Za-z0-9]{20,})\b/g;
const maximumDepth = 8;

const sanitizeText = (value: string) => value
  .replace(phoneLikeValue, '[REDACTED]')
  .replace(emailLikeValue, '[REDACTED]')
  .replace(secretLikeValue, '[REDACTED]');

const sanitizeValue = (
  key: string,
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
): string | number | boolean | null | readonly unknown[] | Readonly<Record<string, unknown>> | undefined => {
  if (sensitiveFieldName.test(key) || !approvedFieldNames.has(key)) return undefined;
  if (depth > maximumDepth) return '[REDACTED]';
  if (typeof value === 'string') {
    if (safeIdentifierFieldName.test(key)) return /^org_[A-Za-z0-9_-]{1,64}$/.test(value) ? value : undefined;
    return approvedMetadata.get(key)?.has(value) ? sanitizeText(value) : undefined;
  }
  if (typeof value === 'number') {
    const range = approvedNumericRanges.get(key);
    return range && Number.isSafeInteger(value) && value >= range.minimum && value <= range.maximum ? value : undefined;
  }
  if (value === null || typeof value === 'boolean') return undefined;
  if (value instanceof Error) return { errorName: 'Error' };
  if (typeof value === 'object') {
    if (seen.has(value)) return '[REDACTED]';
    seen.add(value);
    try {
      const descriptors = Object.getOwnPropertyDescriptors(value);
      if (Array.isArray(value)) {
        const length = descriptors.length?.value;
        if (typeof length !== 'number') return '[REDACTED]';
        return Array.from({ length }, (_, index) => {
          const descriptor = descriptors[String(index)];
          if (!descriptor || !('value' in descriptor)) return '[REDACTED]';
          return sanitizeValue('value', descriptor.value, depth + 1, seen) ?? '[REDACTED]';
        });
      }
      return Object.fromEntries(Object.entries(descriptors).flatMap(([nestedKey, descriptor]) => {
        if (!approvedFieldNames.has(nestedKey)) return [];
        if (!('value' in descriptor)) return [];
        const sanitized = sanitizeValue(nestedKey, descriptor.value, depth + 1, seen);
        return sanitized === undefined ? [] : [[nestedKey, sanitized]];
      }));
    } catch {
      return '[REDACTED]';
    }
  }
  return '[REDACTED]';
};

const safeFields = (fields: LogFields): LogRecord['fields'] => {
  try {
    const descriptors = Object.getOwnPropertyDescriptors(fields);
    return Object.fromEntries(Object.entries(descriptors).flatMap(([key, descriptor]) => {
      if (!('value' in descriptor)) return [];
      const sanitized = sanitizeValue(key, descriptor.value, 0, new WeakSet());
      return sanitized === undefined ? [] : [[key, sanitized]];
    }));
  } catch {
    return {};
  }
};

const consoleSink: LogSink = (record) => {
  const line = JSON.stringify(record);
  if (record.level === 'error') console.error(line);
  else if (record.level === 'warn') console.warn(line);
  else console.info(line);
};

export const createLogger = (sink: LogSink = consoleSink) => ({
  info: (event: string, fields: LogFields = {}) => {
    if (!approvedEvents.has(event)) return;
    sink({ level: 'info', event, timestamp: new Date().toISOString(), fields: safeFields(fields) });
  },
  warn: (event: string, fields: LogFields = {}) => {
    if (!approvedEvents.has(event)) return;
    sink({ level: 'warn', event, timestamp: new Date().toISOString(), fields: safeFields(fields) });
  },
  error: (event: string, fields: LogFields = {}) => {
    if (!approvedEvents.has(event)) return;
    sink({ level: 'error', event, timestamp: new Date().toISOString(), fields: safeFields(fields) });
  },
});

export type Logger = ReturnType<typeof createLogger>;
