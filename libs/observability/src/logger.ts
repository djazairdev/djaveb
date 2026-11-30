export type LogLevel = 'info' | 'warn' | 'error';
export type LogFields = Readonly<Record<string, string | number | boolean | null>>;
export type LogRecord = Readonly<{
  level: LogLevel;
  event: string;
  timestamp: string;
  fields: LogFields;
}>;

export type LogSink = (record: LogRecord) => void;

const sensitiveFieldName = /(?:api.?key|authorization|cookie|credential|email|otp|password|phone|secret|token|turnstile)/i;

const safeFields = (fields: LogFields): LogFields => Object.fromEntries(
  Object.entries(fields).filter(([key]) => !sensitiveFieldName.test(key)),
);

const consoleSink: LogSink = (record) => {
  const line = JSON.stringify(record);
  if (record.level === 'error') console.error(line);
  else if (record.level === 'warn') console.warn(line);
  else console.info(line);
};

export const createLogger = (sink: LogSink = consoleSink) => ({
  info: (event: string, fields: LogFields = {}) => sink({ level: 'info', event, timestamp: new Date().toISOString(), fields: safeFields(fields) }),
  warn: (event: string, fields: LogFields = {}) => sink({ level: 'warn', event, timestamp: new Date().toISOString(), fields: safeFields(fields) }),
  error: (event: string, fields: LogFields = {}) => sink({ level: 'error', event, timestamp: new Date().toISOString(), fields: safeFields(fields) }),
});

export type Logger = ReturnType<typeof createLogger>;
