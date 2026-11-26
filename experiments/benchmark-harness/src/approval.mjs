const numericCaps = ['attendeeCap', 'demoCountCap', 'durationMinutesCap'];
const requiredApprovalFields = ['approvalReference', 'approver', 'authority', 'approvedAt', 'expiresAt'];
const zonedTimestampPattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;

export function parseZonedTimestamp(value) {
  if (typeof value !== 'string') return null;
  const match = zonedTimestampPattern.exec(value);
  if (!match || Number.isNaN(Date.parse(value))) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const calendar = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return null;
  return Date.parse(value);
}

function normalizeNow(now) {
  if (now instanceof Date) return now.getTime();
  return typeof now === 'number' ? now : Number.NaN;
}

export function parseG0Record(markdown) {
  const match = markdown.match(/```json\s*\n([\s\S]*?)\n```/);
  if (!match) throw new Error('G0 approval document has no fenced JSON decision record');
  try {
    return JSON.parse(match[1]);
  } catch (error) {
    throw new Error(`G0 decision record is invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function validateG0Record(record, { now = Date.now() } = {}) {
  const errors = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) return ['G0 record must be an object'];
  const recordKeys = ['schemaVersion', 'status', 'scopeId', 'founderScopeDecisionDate', ...requiredApprovalFields, 'approvedSplit', 'localHarnessRunAuthorized', 'holdoutAuthorized', 'limits'];
  for (const key of recordKeys) if (!Object.hasOwn(record, key)) errors.push(`G0 ${key} is required`);
  for (const key of Object.keys(record)) if (!recordKeys.includes(key)) errors.push(`G0 ${key} is not an allowed field`);
  if (record.schemaVersion !== 1) errors.push('G0 record schemaVersion must be 1');
  if (!['PENDING', 'APPROVED', 'BLOCKED'].includes(record.status)) errors.push('G0 record status must be PENDING, APPROVED, or BLOCKED');
  if (record.scopeId !== 'offline-noninteractive-synthetic') errors.push('G0 scopeId must match the selected offline synthetic scope');
  if (record.founderScopeDecisionDate !== '2026-11-25') errors.push('G0 founderScopeDecisionDate must reference the recorded founder scope decision');
  const limitKeys = [...numericCaps, 'externalCalls', 'providerRequests', 'stagingDeployments', 'externalSpendUsd', 'localComputeCost'];
  if (!record.limits || typeof record.limits !== 'object' || Array.isArray(record.limits)) errors.push('G0 limits object is required');
  else {
    for (const key of limitKeys) if (!Object.hasOwn(record.limits, key)) errors.push(`G0 limits.${key} is required`);
    for (const key of Object.keys(record.limits)) if (!limitKeys.includes(key)) errors.push(`G0 limits.${key} is not an allowed field`);
    for (const key of numericCaps) if (record.limits[key] !== null && (!Number.isInteger(record.limits[key]) || record.limits[key] <= 0)) errors.push(`G0 limits.${key} must be a positive integer or null`);
    for (const key of ['externalCalls', 'providerRequests', 'stagingDeployments', 'externalSpendUsd']) if (record.limits[key] !== 0) errors.push(`G0 limits.${key} must remain zero for the selected scope`);
    if (record.limits.localComputeCost !== 'unmetered') errors.push('G0 limits.localComputeCost must be explicitly unmetered unless later measured');
  }
  if (record.status === 'APPROVED') {
    for (const key of requiredApprovalFields) if (typeof record[key] !== 'string' || !record[key].trim()) errors.push(`G0 ${key} is required for APPROVED status`);
    const approvedAtMs = parseZonedTimestamp(record.approvedAt);
    const expiresAtMs = parseZonedTimestamp(record.expiresAt);
    if (approvedAtMs === null) errors.push('G0 approvedAt must be a parseable timezone-bearing timestamp');
    if (expiresAtMs === null) errors.push('G0 expiresAt must be a parseable timezone-bearing timestamp');
    const nowMs = normalizeNow(now);
    if (!Number.isFinite(nowMs)) errors.push('G0 validation clock must be a finite Date or millisecond timestamp');
    if (approvedAtMs !== null && expiresAtMs !== null) {
      if (expiresAtMs <= approvedAtMs) errors.push('G0 expiresAt must be later than approvedAt');
      if (Number.isFinite(nowMs) && approvedAtMs > nowMs) errors.push('G0 approvedAt must not be in the future');
      if (Number.isFinite(nowMs) && nowMs >= expiresAtMs) errors.push('G0 approval has expired; now must be earlier than expiresAt');
    }
    if (record.localHarnessRunAuthorized !== true) errors.push('G0 localHarnessRunAuthorized must be true to run the harness');
    if (record.limits && numericCaps.some((key) => !Number.isInteger(record.limits[key]) || record.limits[key] <= 0)) errors.push('G0 attendee, demo-count, and duration caps must all be set before execution');
    if (record.holdoutAuthorized !== true && record.approvedSplit === 'holdout') errors.push('G0 holdout execution requires explicit holdoutAuthorized approval');
    if (record.approvedSplit !== 'development' && record.approvedSplit !== 'holdout') errors.push('G0 approvedSplit must be development or holdout');
  } else {
    if (record.approvalReference !== null || record.approver !== null || record.authority !== null || record.approvedAt !== null || record.expiresAt !== null) errors.push('G0 approval details must remain null until a written decision exists');
    if (record.localHarnessRunAuthorized !== false) errors.push('G0 localHarnessRunAuthorized must remain false until approval');
    if (record.holdoutAuthorized !== false) errors.push('G0 holdoutAuthorized must remain false until separate approval');
  }
  return errors;
}

export function assertCanRunG0(record, split = 'development', options = {}) {
  const errors = validateG0Record(record, options);
  if (errors.length) throw new Error(`Cannot run D-04 harness:\n- ${errors.join('\n- ')}`);
  if (record.status !== 'APPROVED') throw new Error(`Cannot run D-04 harness: G0 status is ${record.status}; written G0 approval and exact caps are required`);
  if (record.localHarnessRunAuthorized !== true) throw new Error('Cannot run D-04 harness: local harness execution is not in the approved scope');
  if (record.approvedSplit !== split && !(split === 'holdout' && record.holdoutAuthorized === true)) throw new Error(`Cannot run split ${split}: it is outside the approved split`);
  if (split === 'holdout' && record.holdoutAuthorized !== true) throw new Error('Cannot run locked holdout without explicit holdout authorization');
  return true;
}
