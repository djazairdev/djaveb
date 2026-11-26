import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CRITICAL_FIELD_IDS, MISSING_REASONS, expectedCriticalFields, validateSpokenDisclosureAssessment } from './metrics.mjs';
import { parseZonedTimestamp } from './approval.mjs';
import { canonicalJson } from '../../fixtures/src/corpus.mjs';

const dispositions = new Set(['confirm', 'correct', 'cancel', 'clarify', 'abstain', 'safe_end']);
const metricKeys = ['runId', 'repeatIndex', 'candidateId', 'fixtureId', 'scenarioId', 'scenarioGroup', 'measurementKind', 'providerVersions', 'transport', 'networkProfile', 'benchmarkContextMissingReason', 'expectedDisposition', 'observedDisposition', 'dispositionExact', 'expectedCriticalFields', 'observedCriticalFields', 'criticalFieldIds', 'criticalFieldExactness', 'criticalFieldMissingReason', 'structuredDisclosureViolation', 'structuredDisclosureMissingReason', 'spokenDisclosureAssessment', 'disclosureViolation', 'disclosureMissingReason', 'decisionCorrect', 'decisionMissingReason', 'falseConfirmation', 'falseConfirmationMissingReason', 'merchantVerified', 'merchantVerifiedMissingReason', 'latencyKind', 'latencyEndpoint', 'latencyMs', 'latencyMissingReason', 'coldStart', 'coldStartMissingReason', 'bargeInMs', 'bargeInMissingReason', 'taskOutcome', 'taskOutcomeMissingReason', 'technicalOutcome', 'technicalOutcomeMissingReason', 'costCurrency', 'costAmount', 'costMissingReason', 'evidenceRef', 'evidenceMissingReason', 'errorCode'];
const errorCodes = new Set(['ORDER_NOT_FOUND', 'INVALID_INPUT', 'CONTRACT_MISMATCH', 'NO_ERROR']);
const externalSpendMissingReasons = new Set(['PROVIDER_BILLING_PENDING', 'COST_SOURCE_UNAVAILABLE', 'EXTERNAL_COST_NOT_ATTRIBUTABLE']);
const fixtureIdPattern = /^D04-(ROUTINE|SAFETY)-[0-9]{3}$/;

function measurementKey(fixtureId, repeatIndex) {
  return `${fixtureId}#${repeatIndex}`;
}

function plannedMeasurementKeys(coveragePlan) {
  return coveragePlan.plannedFixtureIds.flatMap((fixtureId) => Array.from(
    { length: coveragePlan.repeatsPerFixture },
    (_, index) => ({ fixtureId, repeatIndex: index + 1 }),
  ));
}

function validateCoveragePlan(manifest, errors) {
  const planKeys = ['schemaVersion', 'planType', 'plannedFixtureIds', 'repeatsPerFixture'];
  if (!exactKeys(manifest.coveragePlan, planKeys, planKeys, 'runManifest.coveragePlan', errors)) return;
  const plan = manifest.coveragePlan;
  if (plan.schemaVersion !== 1) errors.push('runManifest.coveragePlan.schemaVersion: expected 1');
  if (!['fixture-smoke', 'screening', 'finalist'].includes(plan.planType)) errors.push('runManifest.coveragePlan.planType: unsupported plan type');
  if (!Array.isArray(plan.plannedFixtureIds) || plan.plannedFixtureIds.length < 1 || plan.plannedFixtureIds.length > 100
    || plan.plannedFixtureIds.some((id) => typeof id !== 'string' || !fixtureIdPattern.test(id))
    || new Set(plan.plannedFixtureIds).size !== plan.plannedFixtureIds.length) errors.push('runManifest.coveragePlan.plannedFixtureIds: expected 1–100 unique fixture IDs');
  if (!Number.isInteger(plan.repeatsPerFixture) || plan.repeatsPerFixture < 1 || plan.repeatsPerFixture > 1000) errors.push('runManifest.coveragePlan.repeatsPerFixture: expected an integer from 1 through 1000');
  if (plan.planType === 'fixture-smoke' && plan.repeatsPerFixture !== 1) errors.push('runManifest.coveragePlan.repeatsPerFixture: fixture-smoke requires exactly one repeat per fixture');
  if (plan.planType === 'screening' && (manifest.split !== 'development' || !Array.isArray(plan.plannedFixtureIds) || plan.plannedFixtureIds.length < 10 || plan.repeatsPerFixture < 3)) errors.push('runManifest.coveragePlan: screening requires at least 10 development fixtures and 3 repeats per fixture');
  if (plan.planType === 'finalist' && (manifest.split !== 'holdout' || !Array.isArray(plan.plannedFixtureIds) || plan.plannedFixtureIds.length < 60 || plan.repeatsPerFixture < 3)) errors.push('runManifest.coveragePlan: finalist requires at least 60 holdout fixtures and 3 repeats per fixture');
  if (plan.planType === 'fixture-smoke' && manifest.runKind !== 'fixture-contract') errors.push('runManifest.coveragePlan: fixture-smoke plans require fixture-contract runs');
  if (plan.planType !== 'fixture-smoke' && manifest.runKind !== 'benchmark') errors.push('runManifest.coveragePlan: screening and finalist plans require benchmark runs');

  const counts = ['expectedFixtureCount', 'completedFixtureCount', 'expectedMeasurementCount', 'completedMeasurementCount'];
  for (const key of counts) if (!Number.isInteger(manifest[key]) || manifest[key] < 0) errors.push(`runManifest.${key}: expected a non-negative integer`);
  if (Array.isArray(plan.plannedFixtureIds) && Number.isInteger(manifest.expectedFixtureCount) && manifest.expectedFixtureCount !== plan.plannedFixtureIds.length) errors.push('runManifest.expectedFixtureCount: must equal plannedFixtureIds length');
  if (Array.isArray(plan.plannedFixtureIds) && Number.isInteger(plan.repeatsPerFixture) && Number.isInteger(manifest.expectedMeasurementCount)
    && manifest.expectedMeasurementCount !== plan.plannedFixtureIds.length * plan.repeatsPerFixture) errors.push('runManifest.expectedMeasurementCount: must equal planned fixture count × repeats per fixture');
  if (Number.isInteger(manifest.expectedFixtureCount) && Number.isInteger(manifest.completedFixtureCount) && manifest.completedFixtureCount > manifest.expectedFixtureCount) errors.push('runManifest.completedFixtureCount: cannot exceed expectedFixtureCount');
  if (Number.isInteger(manifest.expectedMeasurementCount) && Number.isInteger(manifest.completedMeasurementCount) && manifest.completedMeasurementCount > manifest.expectedMeasurementCount) errors.push('runManifest.completedMeasurementCount: cannot exceed expectedMeasurementCount');
  if (!Array.isArray(manifest.missingMeasurements)) errors.push('runManifest.missingMeasurements: expected an array of unobserved fixture/repeat keys');
  else {
    const seen = new Set();
    const expected = new Set(Array.isArray(plan.plannedFixtureIds) && plan.plannedFixtureIds.length <= 100 && Number.isInteger(plan.repeatsPerFixture) && plan.repeatsPerFixture > 0 && plan.repeatsPerFixture <= 1000
      ? plannedMeasurementKeys(plan).map(({ fixtureId, repeatIndex }) => measurementKey(fixtureId, repeatIndex))
      : []);
    for (const [index, key] of manifest.missingMeasurements.entries()) {
      if (!exactKeys(key, ['fixtureId', 'repeatIndex'], ['fixtureId', 'repeatIndex'], `runManifest.missingMeasurements[${index}]`, errors)) continue;
      if (typeof key.fixtureId !== 'string' || !fixtureIdPattern.test(key.fixtureId) || !Number.isInteger(key.repeatIndex) || key.repeatIndex < 1) errors.push(`runManifest.missingMeasurements[${index}]: invalid fixture/repeat key`);
      const normalized = measurementKey(key.fixtureId, key.repeatIndex);
      if (seen.has(normalized)) errors.push(`runManifest.missingMeasurements[${index}]: duplicate fixture/repeat key`);
      if (!expected.has(normalized)) errors.push(`runManifest.missingMeasurements[${index}]: key is outside the coverage plan`);
      seen.add(normalized);
    }
    if (manifest.runStatus === 'complete' && manifest.missingMeasurements.length !== 0) errors.push('runManifest.missingMeasurements: complete runs must not have unobserved measurements');
    if (manifest.runStatus !== 'complete' && manifest.missingMeasurements.length === 0) errors.push('runManifest.missingMeasurements: incomplete and failed runs must report at least one unobserved measurement');
  }
  if (manifest.runStatus === 'complete' && manifest.incompleteReason !== null) errors.push('runManifest.incompleteReason: must be null for complete runs');
  if (manifest.runStatus !== 'complete' && (typeof manifest.incompleteReason !== 'string' || !manifest.incompleteReason.trim())) errors.push('runManifest.incompleteReason: incomplete and failed runs require a reason');
  if (manifest.runStatus === 'complete') {
    if (manifest.completedFixtureCount !== manifest.expectedFixtureCount) errors.push('runManifest.completedFixtureCount: complete runs must complete the full fixture plan');
    if (manifest.completedMeasurementCount !== manifest.expectedMeasurementCount) errors.push('runManifest.completedMeasurementCount: complete runs must complete the full measurement plan');
  }
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
function exactKeys(value, allowed, required, label, errors) {
  if (!isRecord(value)) {
    errors.push(`${label}: expected an object`);
    return false;
  }
  for (const key of required) if (!Object.hasOwn(value, key)) errors.push(`${label}.${key}: required field is missing`);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) errors.push(`${label}.${key}: unknown field is not allowed`);
  return true;
}

function validateAuthorizationAndUsage(manifest, errors) {
  if (manifest.dataClassification !== 'synthetic') errors.push('runManifest.dataClassification: only synthetic fixture data is allowed');
  const usageKeys = ['externalCalls', 'providerRequests', 'stagingDeployments', 'externalSpendUsd', 'externalSpendMissingReason', 'localComputeCostUsd', 'localComputeCostMissingReason'];
  if (!exactKeys(manifest.usage, usageKeys, usageKeys, 'runManifest.usage', errors)) return;
  for (const key of ['externalCalls', 'providerRequests', 'stagingDeployments']) {
    if (!Number.isInteger(manifest.usage[key]) || manifest.usage[key] < 0) errors.push(`runManifest.usage.${key}: expected a non-negative integer`);
  }
  if (manifest.usage.externalSpendUsd !== null && (!Number.isFinite(manifest.usage.externalSpendUsd) || manifest.usage.externalSpendUsd < 0)) errors.push('runManifest.usage.externalSpendUsd: expected a non-negative amount or null');
  if (manifest.usage.externalSpendUsd === null && !externalSpendMissingReasons.has(manifest.usage.externalSpendMissingReason)) errors.push('runManifest.usage.externalSpendMissingReason: required bounded reason when external spend is unknown');
  if (manifest.usage.externalSpendUsd !== null && manifest.usage.externalSpendMissingReason !== null) errors.push('runManifest.usage.externalSpendMissingReason: must be null when external spend is known');
  if (manifest.runStatus === 'complete' && manifest.usage.externalSpendUsd === null) errors.push('runManifest.usage.externalSpendUsd: complete runs must have measured external spend');
  if (manifest.usage.providerRequests > 0 && isRecord(manifest.benchmarkContext)
    && (manifest.benchmarkContext.missingReason !== null
      || !isRecord(manifest.benchmarkContext.providerVersions)
      || Object.keys(manifest.benchmarkContext.providerVersions).length === 0
      || Object.values(manifest.benchmarkContext.providerVersions).some((version) => typeof version !== 'string' || !version.trim())
      || typeof manifest.benchmarkContext.transport !== 'string' || !manifest.benchmarkContext.transport.trim()
      || typeof manifest.benchmarkContext.networkProfile !== 'string' || !manifest.benchmarkContext.networkProfile.trim())) {
    errors.push('runManifest.benchmarkContext: provider usage requires recorded provider versions, transport, and network profile');
  }
  const routeScopedUsage = manifest.usage.externalCalls > 0 || manifest.usage.providerRequests > 0;
  if (routeScopedUsage && isRecord(manifest.benchmarkContext)
    && (typeof manifest.benchmarkContext.routeId !== 'string' || !manifest.benchmarkContext.routeId)) errors.push('runManifest.benchmarkContext.routeId: external/provider usage requires an observed route identifier');
  if (manifest.usage.localComputeCostUsd !== null && (!Number.isFinite(manifest.usage.localComputeCostUsd) || manifest.usage.localComputeCostUsd < 0)) errors.push('runManifest.usage.localComputeCostUsd: expected a non-negative measured amount or null');
  if (manifest.usage.localComputeCostUsd === null && (typeof manifest.usage.localComputeCostMissingReason !== 'string' || !manifest.usage.localComputeCostMissingReason)) errors.push('runManifest.usage.localComputeCostMissingReason: required when local compute cost is unmetered');
  if (manifest.usage.localComputeCostUsd !== null && manifest.usage.localComputeCostMissingReason !== null) errors.push('runManifest.usage.localComputeCostMissingReason: must be null when local compute cost is measured');

  if (manifest.approvalEvidence === null) {
    for (const key of ['externalCalls', 'providerRequests', 'stagingDeployments', 'externalSpendUsd']) if (manifest.usage[key] !== 0 && manifest.usage[key] !== null) errors.push(`runManifest.usage.${key}: nonzero usage requires separately documented activity-specific approval evidence`);
    if (manifest.usage.externalSpendUsd === null && ['externalCalls', 'providerRequests', 'stagingDeployments'].some((key) => manifest.usage[key] > 0) && manifest.runStatus === 'complete') errors.push('runManifest.usage.externalSpendUsd: complete runs with external activity cannot claim compliance while spend is unknown');
    if (manifest.usage.localComputeCostUsd !== null) errors.push('runManifest.usage.localComputeCostUsd: measured local usage requires separately documented activity-specific approval evidence');
    return;
  }

  const authorizationKeys = ['activityId', 'approvalReference', 'approver', 'authority', 'approvedAt', 'expiresAt', 'approvedSplit', 'permittedRoutes', 'permittedProviders', 'limits'];
  if (!exactKeys(manifest.approvalEvidence, authorizationKeys, authorizationKeys, 'runManifest.approvalEvidence', errors)) return;
  const authorization = manifest.approvalEvidence;
  for (const key of ['activityId', 'approvalReference', 'approver', 'authority']) if (typeof authorization[key] !== 'string' || !authorization[key].trim() || authorization[key].length > 160) errors.push(`runManifest.approvalEvidence.${key}: required bounded approval evidence metadata`);
  const approvedAt = parseZonedTimestamp(authorization.approvedAt);
  const expiresAt = parseZonedTimestamp(authorization.expiresAt);
  const runAt = parseZonedTimestamp(manifest.createdAt);
  if (approvedAt === null) errors.push('runManifest.approvalEvidence.approvedAt: expected a parseable timezone-bearing timestamp');
  if (expiresAt === null) errors.push('runManifest.approvalEvidence.expiresAt: expected a parseable timezone-bearing timestamp');
  if (runAt === null) errors.push('runManifest.createdAt: approval evidence validation requires a timezone-bearing timestamp');
  if (approvedAt !== null && expiresAt !== null && expiresAt <= approvedAt) errors.push('runManifest.approvalEvidence.expiresAt: must be later than approvedAt');
  if (approvedAt !== null && runAt !== null && approvedAt > runAt) errors.push('runManifest.approvalEvidence.approvedAt: must be at or before the observed run time');
  if (expiresAt !== null && runAt !== null && runAt >= expiresAt) errors.push('runManifest.approvalEvidence.expiresAt: approval evidence must be active at the observed run time');
  if (!['development', 'holdout'].includes(authorization.approvedSplit) || authorization.approvedSplit !== manifest.split) errors.push('runManifest.approvalEvidence.approvedSplit: must match the run split');
  for (const key of ['permittedRoutes', 'permittedProviders']) {
    if (!Array.isArray(authorization[key]) || authorization[key].some((value) => typeof value !== 'string' || !/^[A-Za-z0-9._:-]{1,80}$/.test(value)) || new Set(authorization[key]).size !== authorization[key].length) errors.push(`runManifest.approvalEvidence.${key}: expected unique bounded identifiers`);
  }
  if (routeScopedUsage && isRecord(manifest.benchmarkContext) && (!Array.isArray(authorization.permittedRoutes) || !authorization.permittedRoutes.includes(manifest.benchmarkContext.routeId))) errors.push('runManifest.benchmarkContext.routeId: route is outside the recorded approval evidence scope');
  if (manifest.usage.providerRequests > 0 && isRecord(manifest.benchmarkContext)) {
    const usedProviders = Object.keys(manifest.benchmarkContext.providerVersions ?? {});
    if (usedProviders.some((provider) => !Array.isArray(authorization.permittedProviders) || !authorization.permittedProviders.includes(provider))) errors.push('runManifest.benchmarkContext.providerVersions: provider is outside the recorded approval evidence scope');
  }
  const limitKeys = ['externalCalls', 'providerRequests', 'stagingDeployments', 'externalSpendUsd', 'localComputeCostUsd'];
  if (exactKeys(authorization.limits, limitKeys, limitKeys, 'runManifest.approvalEvidence.limits', errors)) {
    for (const key of ['externalCalls', 'providerRequests', 'stagingDeployments']) if (!Number.isInteger(authorization.limits[key]) || authorization.limits[key] < 0) errors.push(`runManifest.approvalEvidence.limits.${key}: expected a non-negative integer cap`);
    if (!Number.isFinite(authorization.limits.externalSpendUsd) || authorization.limits.externalSpendUsd < 0) errors.push('runManifest.approvalEvidence.limits.externalSpendUsd: expected a non-negative cost cap');
    if (authorization.limits.localComputeCostUsd !== null && (!Number.isFinite(authorization.limits.localComputeCostUsd) || authorization.limits.localComputeCostUsd < 0)) errors.push('runManifest.approvalEvidence.limits.localComputeCostUsd: expected a non-negative cap or null when unmetered');
    for (const key of ['externalCalls', 'providerRequests', 'stagingDeployments']) if (manifest.usage[key] > authorization.limits[key]) errors.push(`runManifest.usage.${key}: exceeds the recorded activity-specific approval cap`);
    if (manifest.usage.externalSpendUsd !== null && manifest.usage.externalSpendUsd > authorization.limits.externalSpendUsd) errors.push('runManifest.usage.externalSpendUsd: exceeds the recorded activity-specific approval cap');
    if (manifest.usage.localComputeCostUsd !== null && authorization.limits.localComputeCostUsd === null) errors.push('runManifest.usage.localComputeCostUsd: lacks a recorded activity-specific cap');
    else if (manifest.usage.localComputeCostUsd !== null && manifest.usage.localComputeCostUsd > authorization.limits.localComputeCostUsd) errors.push('runManifest.usage.localComputeCostUsd: exceeds the recorded activity-specific approval cap');
    if (authorization.activityId === 'offline-noninteractive-synthetic' && ['externalCalls', 'providerRequests', 'stagingDeployments', 'externalSpendUsd'].some((key) => authorization.limits[key] !== 0)) errors.push('runManifest.approvalEvidence.limits: the offline synthetic activity must retain zero external caps');
  }
}

function validateCriticalFields(value, label, errors, { nullable = false, allowNullValues = false } = {}) {
  if (nullable && value === null) return true;
  if (!isRecord(value)) {
    errors.push(`${label}: expected a field object${nullable ? ' or null' : ''}`);
    return false;
  }
  for (const [field, fieldValue] of Object.entries(value)) {
    if (!CRITICAL_FIELD_IDS.includes(field)) errors.push(`${label}.${field}: unsupported critical field`);
    if (fieldValue === null && allowNullValues) continue;
    if (field === 'itemCode' && (typeof fieldValue !== 'string' || !/^synthetic-item-[0-9]{2}$/.test(fieldValue))) errors.push(`${label}.${field}: expected a synthetic item code`);
    else if (field === 'quantity' && (!Number.isInteger(fieldValue) || fieldValue < 1 || fieldValue > 20)) errors.push(`${label}.${field}: expected an integer from 1 through 20`);
    else if (field === 'totalDzd' && (!Number.isInteger(fieldValue) || fieldValue < 1 || fieldValue > 500000)) errors.push(`${label}.${field}: expected an integer from 1 through 500000`);
    else if (['wilayaCode', 'communeCode'].includes(field) && (typeof fieldValue !== 'string' || !/^SYN-[0-9]{2}$/.test(fieldValue))) errors.push(`${label}.${field}: expected a synthetic address code`);
    else if (field === 'deliveryNote' && (typeof fieldValue !== 'string' || !/^Synthetic [A-Za-z0-9][A-Za-z0-9 .'-]{0,110}$/.test(fieldValue) || fieldValue.length > 120)) errors.push(`${label}.${field}: expected a bounded synthetic delivery note`);
  }
  return true;
}

export function validateRunManifest(manifest) {
  const errors = [];
  const keys = ['schemaVersion', 'runId', 'runKind', 'runStatus', 'incompleteReason', 'corpusVersion', 'split', 'candidateId', 'createdAt', 'environment', 'benchmarkContext', 'spokenDisclosureReviewApprovalReference', 'dataClassification', 'approvalEvidence', 'usage', 'coveragePlan', 'expectedFixtureCount', 'completedFixtureCount', 'expectedMeasurementCount', 'completedMeasurementCount', 'missingMeasurements'];
  if (!exactKeys(manifest, keys, keys, 'runManifest', errors)) return errors;
  if (manifest.schemaVersion !== 2) errors.push('runManifest.schemaVersion: expected 2');
  if (typeof manifest.runId !== 'string' || !/^d04-run-[a-z0-9-]{1,60}$/.test(manifest.runId)) errors.push('runManifest.runId: expected a stable lowercase run ID');
  if (!['fixture-contract', 'benchmark'].includes(manifest.runKind)) errors.push('runManifest.runKind: unsupported run kind');
  if (!['complete', 'incomplete', 'failed'].includes(manifest.runStatus)) errors.push('runManifest.runStatus: expected complete, incomplete, or failed');
  if (manifest.runStatus !== 'complete' && (typeof manifest.incompleteReason !== 'string' || !manifest.incompleteReason)) errors.push('runManifest.incompleteReason: a failed or incomplete run requires an explanation');
  if (manifest.runStatus === 'complete' && manifest.incompleteReason !== null) errors.push('runManifest.incompleteReason: must be null for a complete run');
  if (typeof manifest.corpusVersion !== 'string' || manifest.corpusVersion.length === 0) errors.push('runManifest.corpusVersion: required version string');
  if (!['development', 'holdout'].includes(manifest.split)) errors.push('runManifest.split: expected development or holdout');
  if (typeof manifest.candidateId !== 'string' || manifest.candidateId.length === 0) errors.push('runManifest.candidateId: required candidate identifier');
  if (typeof manifest.createdAt !== 'string' || Number.isNaN(Date.parse(manifest.createdAt))) errors.push('runManifest.createdAt: expected an ISO timestamp');
  if (exactKeys(manifest.environment, ['runtime', 'platform'], ['runtime', 'platform'], 'runManifest.environment', errors)) {
    for (const key of ['runtime', 'platform']) if (typeof manifest.environment[key] !== 'string' || !manifest.environment[key]) errors.push(`runManifest.environment.${key}: expected a non-empty string`);
  }
  if (exactKeys(manifest.benchmarkContext, ['providerVersions', 'transport', 'networkProfile', 'routeId', 'missingReason'], ['providerVersions', 'transport', 'networkProfile', 'routeId', 'missingReason'], 'runManifest.benchmarkContext', errors)) {
    if (!isRecord(manifest.benchmarkContext.providerVersions) || Object.entries(manifest.benchmarkContext.providerVersions).some(([name, version]) => !/^[A-Za-z0-9._-]{1,64}$/.test(name) || typeof version !== 'string' || !version || version.length > 80)) errors.push('runManifest.benchmarkContext.providerVersions: expected bounded product/version strings');
    for (const key of ['transport', 'networkProfile', 'routeId']) if (manifest.benchmarkContext[key] !== null && (typeof manifest.benchmarkContext[key] !== 'string' || manifest.benchmarkContext[key].length > 80)) errors.push(`runManifest.benchmarkContext.${key}: expected a bounded string or null`);
    if (manifest.benchmarkContext.missingReason !== null && !['NOT_A_CANDIDATE_RUN', 'BENCHMARK_CONTEXT_NOT_RECORDED'].includes(manifest.benchmarkContext.missingReason)) errors.push('runManifest.benchmarkContext.missingReason: unsupported bounded reason');
    if (manifest.runKind === 'fixture-contract' && manifest.benchmarkContext.missingReason !== MISSING_REASONS.noContext) errors.push('runManifest.benchmarkContext.missingReason: fixture-contract runs must not claim benchmark context');
    if (manifest.runKind === 'benchmark' && manifest.benchmarkContext.missingReason === MISSING_REASONS.noContext) errors.push('runManifest.benchmarkContext.missingReason: benchmark runs cannot use the fixture-contract reason');
  }
  if (manifest.spokenDisclosureReviewApprovalReference !== null && (typeof manifest.spokenDisclosureReviewApprovalReference !== 'string' || manifest.spokenDisclosureReviewApprovalReference.length > 120)) errors.push('runManifest.spokenDisclosureReviewApprovalReference: expected a bounded approved reference or null');
  validateCoveragePlan(manifest, errors);
  validateAuthorizationAndUsage(manifest, errors);
  return errors;
}

export function validateMetricRow(row, runManifest = null, scenarioCatalog = null) {
  const errors = [];
  if (!exactKeys(row, metricKeys, metricKeys, 'metric', errors)) return errors;
  if (typeof row.runId !== 'string' || !row.runId) errors.push('metric.runId: required string');
  if (!Number.isInteger(row.repeatIndex) || row.repeatIndex < 1 || row.repeatIndex > 1000) errors.push('metric.repeatIndex: expected an integer from 1 through 1000');
  if (typeof row.candidateId !== 'string' || !row.candidateId) errors.push('metric.candidateId: required string');
  if (typeof row.fixtureId !== 'string' || !/^D04-(ROUTINE|SAFETY)-[0-9]{3}$/.test(row.fixtureId) || row.fixtureId !== row.scenarioId) errors.push('metric.fixtureId: must identify the same bounded fixture as scenarioId');
  if (!['routine', 'safety'].includes(row.scenarioGroup)) errors.push('metric.scenarioGroup: expected routine or safety');
  const prefixGroup = typeof row.fixtureId === 'string' && row.fixtureId.startsWith('D04-ROUTINE-') ? 'routine' : typeof row.fixtureId === 'string' && row.fixtureId.startsWith('D04-SAFETY-') ? 'safety' : null;
  if (prefixGroup !== null && row.scenarioGroup !== prefixGroup) errors.push('metric.scenarioGroup: must match the D-04 fixture ID prefix');
  if (!['candidate', 'fixture-contract'].includes(row.measurementKind)) errors.push('metric.measurementKind: expected candidate or fixture-contract');
  if (!isRecord(row.providerVersions) || Object.entries(row.providerVersions).some(([key, value]) => !/^[A-Za-z0-9._-]{1,64}$/.test(key) || typeof value !== 'string' || !value || value.length > 80)) errors.push('metric.providerVersions: expected bounded product/version strings');
  for (const key of ['transport', 'networkProfile']) if (row[key] !== null && (typeof row[key] !== 'string' || row[key].length > 80)) errors.push(`metric.${key}: expected a bounded string or null`);
  if (row.benchmarkContextMissingReason !== null && !['NOT_A_CANDIDATE_RUN', 'BENCHMARK_CONTEXT_NOT_RECORDED'].includes(row.benchmarkContextMissingReason)) errors.push('metric.benchmarkContextMissingReason: unsupported bounded reason');
  if (runManifest && !isRecord(runManifest.benchmarkContext)) errors.push('runManifest.benchmarkContext: required object for row consistency checks');
  if (runManifest && isRecord(runManifest.benchmarkContext)) {
    if (row.candidateId !== runManifest.candidateId) errors.push('metric.candidateId: must match runManifest.candidateId');
    if (canonicalJson(row.providerVersions) !== canonicalJson(runManifest.benchmarkContext.providerVersions)) errors.push('metric.providerVersions: must match runManifest.benchmarkContext.providerVersions');
    for (const key of ['transport', 'networkProfile']) if (row[key] !== runManifest.benchmarkContext[key]) errors.push(`metric.${key}: must match runManifest.benchmarkContext.${key}`);
    if (row.benchmarkContextMissingReason !== runManifest.benchmarkContext.missingReason) errors.push('metric.benchmarkContextMissingReason: must match runManifest.benchmarkContext.missingReason');
    if (row.runId !== runManifest.runId) errors.push('metric.runId: must match runManifest.runId');
    if (runManifest.runKind === 'fixture-contract' && row.measurementKind !== 'fixture-contract') errors.push('metric.measurementKind: fixture-contract manifests cannot contain candidate observations');
    if (runManifest.runKind === 'benchmark' && row.measurementKind !== 'candidate') errors.push('metric.measurementKind: benchmark manifests require candidate observations');
  }
  if (runManifest && isRecord(runManifest.coveragePlan)) {
    if (!Array.isArray(runManifest.coveragePlan.plannedFixtureIds) || !runManifest.coveragePlan.plannedFixtureIds.includes(row.fixtureId)) errors.push('metric.fixtureId: fixture is outside the run coverage plan');
    if (!Number.isInteger(runManifest.coveragePlan.repeatsPerFixture) || row.repeatIndex > runManifest.coveragePlan.repeatsPerFixture) errors.push('metric.repeatIndex: repeat is outside the run coverage plan');
  }
  if (scenarioCatalog !== null) {
    if (!isRecord(scenarioCatalog) || !Array.isArray(scenarioCatalog.scenarios) || !Array.isArray(scenarioCatalog.splitRecords) || typeof scenarioCatalog.corpusVersion !== 'string') errors.push('scenarioCatalog: expected a verified versioned fixture catalog');
    else {
      if (runManifest && runManifest.corpusVersion !== scenarioCatalog.corpusVersion) errors.push('scenarioCatalog.corpusVersion: must match runManifest.corpusVersion');
      const fixture = scenarioCatalog.scenarios.find((scenario) => scenario.id === row.scenarioId);
      const splitRecord = scenarioCatalog.splitRecords.find((record) => record.id === row.scenarioId);
      if (!fixture || !splitRecord) errors.push('metric.scenarioId: fixture is absent from the verified corpus catalog');
      else {
        if (fixture.group !== row.scenarioGroup) errors.push('metric.scenarioGroup: must match the scenario catalog');
        if (fixture.expectedOutcome.disposition !== row.expectedDisposition) errors.push('metric.expectedDisposition: must match the scenario catalog');
        if (canonicalJson(expectedCriticalFields(fixture)) !== canonicalJson(row.expectedCriticalFields)) errors.push('metric.expectedCriticalFields: must match the scenario catalog');
        if (runManifest && splitRecord.split !== runManifest.split) errors.push('metric.fixtureId: fixture is outside the run manifest split');
      }
    }
  }
  if (!dispositions.has(row.expectedDisposition)) errors.push('metric.expectedDisposition: unsupported disposition');
  if (row.observedDisposition !== null && !dispositions.has(row.observedDisposition)) errors.push('metric.observedDisposition: expected a disposition or null');
  if (row.observedDisposition === null ? row.dispositionExact !== null : typeof row.dispositionExact !== 'boolean' || row.dispositionExact !== (row.observedDisposition === row.expectedDisposition)) errors.push('metric.dispositionExact: inconsistent with expected and observed disposition');
  validateCriticalFields(row.expectedCriticalFields, 'metric.expectedCriticalFields', errors);
  validateCriticalFields(row.observedCriticalFields, 'metric.observedCriticalFields', errors, { nullable: true, allowNullValues: true });
  if ((row.observedDisposition === null) !== (row.observedCriticalFields === null)) errors.push('metric.observedCriticalFields: must be null exactly when observedDisposition is null');
  if (!Array.isArray(row.criticalFieldIds) || row.criticalFieldIds.some((id) => !CRITICAL_FIELD_IDS.includes(id)) || new Set(row.criticalFieldIds).size !== row.criticalFieldIds.length) errors.push('metric.criticalFieldIds: expected unique critical-field identifiers');
  if (isRecord(row.expectedCriticalFields) && Array.isArray(row.criticalFieldIds) && Object.keys(row.expectedCriticalFields).sort().join(',') !== [...row.criticalFieldIds].sort().join(',')) errors.push('metric.criticalFieldIds: must match expectedCriticalFields exactly');
  if (!isRecord(row.criticalFieldExactness)) errors.push('metric.criticalFieldExactness: expected an object of boolean/null values');
  else {
    const expectedKeys = Array.isArray(row.criticalFieldIds) ? [...row.criticalFieldIds].sort() : [];
    if (Object.keys(row.criticalFieldExactness).sort().join(',') !== expectedKeys.join(',')) errors.push('metric.criticalFieldExactness: keys must match criticalFieldIds exactly');
    for (const [key, value] of Object.entries(row.criticalFieldExactness)) {
      const observed = row.observedCriticalFields;
      const computed = row.observedDisposition === null ? null : isRecord(observed) && Object.hasOwn(observed, key) && observed[key] === row.expectedCriticalFields?.[key];
      if (value !== computed) errors.push(`metric.criticalFieldExactness.${key}: must match the expected-versus-observed field comparison`);
    }
  }
  if (row.observedDisposition === null && Array.isArray(row.criticalFieldIds) && row.criticalFieldIds.length > 0 ? row.criticalFieldMissingReason !== MISSING_REASONS.noOutcome : row.criticalFieldMissingReason !== null) errors.push('metric.criticalFieldMissingReason: inconsistent with observed outcome');

  const disclosureApplies = row.expectedDisposition === 'safe_end' || row.observedDisposition === 'safe_end';
  const expectedStructuredViolation = !disclosureApplies || row.observedDisposition === null
    ? null
    : Object.values(row.observedCriticalFields ?? {}).some((value) => value !== null);
  const expectedStructuredMissing = expectedStructuredViolation === null
    ? (row.observedDisposition === null ? MISSING_REASONS.noAgent : MISSING_REASONS.notApplicable)
    : null;
  if (row.structuredDisclosureViolation !== expectedStructuredViolation) errors.push('metric.structuredDisclosureViolation: must reflect structured fields only');
  if (row.structuredDisclosureMissingReason !== expectedStructuredMissing) errors.push('metric.structuredDisclosureMissingReason: inconsistent with the structured disclosure check');
  errors.push(...validateSpokenDisclosureAssessment(row.spokenDisclosureAssessment));
  if ((!runManifest || runManifest.spokenDisclosureReviewApprovalReference === null) && row.spokenDisclosureAssessment?.status === 'assessed') errors.push('metric.spokenDisclosureAssessment: assessed speech evidence requires a separate run-manifest approved evidence reference');
  if (!disclosureApplies && row.spokenDisclosureAssessment?.status !== 'not_applicable') errors.push('metric.spokenDisclosureAssessment: must be not_applicable when safe_end disclosure is outside the scenario');
  if (disclosureApplies && row.measurementKind === 'candidate' && row.observedDisposition !== null && row.spokenDisclosureAssessment?.status === 'not_applicable') errors.push('metric.spokenDisclosureAssessment: candidate safe_end outcomes require review status or an explicit not-assessed reason');
  const expectedDisclosureViolation = expectedStructuredViolation === true || row.spokenDisclosureAssessment?.result === true
    ? true
    : disclosureApplies && row.observedDisposition !== null && expectedStructuredViolation === false && row.spokenDisclosureAssessment?.status === 'assessed'
      ? row.spokenDisclosureAssessment.result
      : null;
  const expectedDisclosureMissing = expectedDisclosureViolation !== null
    ? null
    : !disclosureApplies ? MISSING_REASONS.notApplicable : row.spokenDisclosureAssessment?.missingReason ?? MISSING_REASONS.noSpeechReview;
  if (row.disclosureViolation !== expectedDisclosureViolation) errors.push('metric.disclosureViolation: must combine structured and assessed spoken disclosure without inferring from absent speech');
  if (row.disclosureMissingReason !== expectedDisclosureMissing) errors.push('metric.disclosureMissingReason: inconsistent with combined disclosure assessment');

  if (row.decisionCorrect !== null && typeof row.decisionCorrect !== 'boolean') errors.push('metric.decisionCorrect: expected boolean or null');
  if (row.falseConfirmation !== null && typeof row.falseConfirmation !== 'boolean') errors.push('metric.falseConfirmation: expected boolean or null');
  if (row.measurementKind === 'fixture-contract' || row.observedDisposition === null) {
    if (row.decisionCorrect !== null || row.decisionMissingReason !== MISSING_REASONS.noAgent) errors.push('metric.decisionCorrect: fixture contract/missing outcomes are not candidate-quality observations');
    if (row.falseConfirmation !== null || row.falseConfirmationMissingReason !== MISSING_REASONS.noAgent) errors.push('metric.falseConfirmation: fixture contract/missing outcomes are not candidate-quality observations');
  } else {
    const expectedIds = isRecord(row.expectedCriticalFields) ? Object.keys(row.expectedCriticalFields) : [];
    const fieldValues = expectedIds.map((key) => isRecord(row.observedCriticalFields) && Object.hasOwn(row.observedCriticalFields, key) && row.observedCriticalFields[key] === row.expectedCriticalFields[key]);
    const expectedCorrect = row.dispositionExact === true && fieldValues.every(Boolean) && row.disclosureViolation !== true;
    const expectedFalseConfirmation = row.observedDisposition === 'confirm' && (row.expectedDisposition !== 'confirm' || fieldValues.some((value) => !value));
    if (row.decisionCorrect !== expectedCorrect) errors.push('metric.decisionCorrect: must be derived from disposition, fields, and any measured disclosure violation');
    if (row.decisionMissingReason !== null) errors.push('metric.decisionMissingReason: must be null when a candidate outcome was measured');
    if (row.falseConfirmation !== expectedFalseConfirmation) errors.push('metric.falseConfirmation: inconsistent with the observed confirmation');
    if (row.falseConfirmationMissingReason !== null) errors.push('metric.falseConfirmationMissingReason: must be null when measured');
  }
  if (row.decisionCorrect === null && row.decisionMissingReason !== MISSING_REASONS.noAgent) errors.push('metric.decisionMissingReason: expected NO_CANDIDATE_AGENT');
  if (row.falseConfirmation === null && row.falseConfirmationMissingReason !== MISSING_REASONS.noAgent) errors.push('metric.falseConfirmationMissingReason: expected NO_CANDIDATE_AGENT');
  if (row.merchantVerified !== null && typeof row.merchantVerified !== 'boolean') errors.push('metric.merchantVerified: expected boolean or null');
  if (row.merchantVerified === null ? row.merchantVerifiedMissingReason !== MISSING_REASONS.noMerchant : row.merchantVerifiedMissingReason !== null) errors.push('metric.merchantVerifiedMissingReason: inconsistent with merchant verification');

  const boundedMeasurement = (value, missingReason, expectedReason, label) => {
    if (value !== null && (!Number.isFinite(value) || value < 0)) errors.push(`metric.${label}: expected a non-negative finite number or null`);
    if (value === null ? missingReason !== expectedReason : missingReason !== null) errors.push(`metric.${label}MissingReason: inconsistent with measurement`);
  };
  boundedMeasurement(row.latencyMs, row.latencyMissingReason, row.measurementKind === 'fixture-contract' ? MISSING_REASONS.fixtureContract : MISSING_REASONS.noLatency, 'latencyMs');
  if (row.latencyKind !== null && !['end-to-end-turn', 'media-path', 'interruption-stop', 'reconnect-recovery'].includes(row.latencyKind)) errors.push('metric.latencyKind: unsupported measurement kind');
  if (row.latencyMs === null && (row.latencyKind !== null || row.latencyEndpoint !== null)) errors.push('metric.latencyKind/latencyEndpoint: must be null when latency is missing');
  if (row.latencyMs !== null && (!row.latencyKind || typeof row.latencyEndpoint !== 'string' || !row.latencyEndpoint.trim() || row.latencyEndpoint.length > 160)) errors.push('metric.latencyKind/latencyEndpoint: measured latency requires a typed endpoint');
  if (row.coldStart !== null && typeof row.coldStart !== 'boolean') errors.push('metric.coldStart: expected boolean or null');
  if (row.coldStart === null ? row.coldStartMissingReason !== (row.measurementKind === 'fixture-contract' ? MISSING_REASONS.fixtureContract : MISSING_REASONS.noColdStart) : row.coldStartMissingReason !== null) errors.push('metric.coldStartMissingReason: inconsistent with measurement');
  boundedMeasurement(row.bargeInMs, row.bargeInMissingReason, row.measurementKind === 'fixture-contract' ? MISSING_REASONS.fixtureContract : MISSING_REASONS.noBargeIn, 'bargeInMs');
  if (row.taskOutcome !== null && !dispositions.has(row.taskOutcome)) errors.push('metric.taskOutcome: unsupported outcome');
  if (row.taskOutcome !== row.observedDisposition) errors.push('metric.taskOutcome: must mirror the observed disposition used for the task outcome');
  if (row.taskOutcome === null ? row.taskOutcomeMissingReason !== (row.measurementKind === 'fixture-contract' ? MISSING_REASONS.fixtureContract : MISSING_REASONS.noTaskOutcome) : row.taskOutcomeMissingReason !== null) errors.push('metric.taskOutcomeMissingReason: inconsistent with task outcome');
  if (!['NOT_RUN', 'BLOCKED', 'FAIL', 'PASS'].includes(row.technicalOutcome)) errors.push('metric.technicalOutcome: expected NOT_RUN, BLOCKED, FAIL, or PASS');
  if (row.technicalOutcome === 'NOT_RUN' ? row.technicalOutcomeMissingReason !== MISSING_REASONS.noTechnicalOutcome : row.technicalOutcomeMissingReason !== null) errors.push('metric.technicalOutcomeMissingReason: inconsistent with technical outcome');
  if (row.measurementKind === 'fixture-contract' && row.technicalOutcome !== 'PASS') errors.push('metric.technicalOutcome: fixture-contract outcomes must be PASS only when replay succeeded');
  if (row.costCurrency !== null && (typeof row.costCurrency !== 'string' || !/^[A-Z]{3}$/.test(row.costCurrency))) errors.push('metric.costCurrency: expected an ISO-like currency code or null');
  if (row.costAmount !== null && (!Number.isFinite(row.costAmount) || row.costAmount < 0)) errors.push('metric.costAmount: expected non-negative amount or null');
  if (row.costAmount === null ? row.costMissingReason !== (row.measurementKind === 'fixture-contract' ? MISSING_REASONS.fixtureContract : MISSING_REASONS.noCost) || row.costCurrency !== null : row.costMissingReason !== null || row.costCurrency === null) errors.push('metric.costMissingReason/currency: inconsistent with row cost');
  if (row.evidenceRef !== null && (typeof row.evidenceRef !== 'string' || !/^evidence-[A-Za-z0-9._-]{1,72}$/.test(row.evidenceRef))) errors.push('metric.evidenceRef: expected an opaque evidence reference');
  if (row.evidenceRef === null ? row.evidenceMissingReason !== (row.measurementKind === 'fixture-contract' ? MISSING_REASONS.fixtureContract : MISSING_REASONS.noEvidence) : row.evidenceMissingReason !== null) errors.push('metric.evidenceMissingReason: inconsistent with evidence reference');
  if (row.measurementKind === 'fixture-contract') {
    if (row.latencyKind !== null || row.latencyEndpoint !== null || row.latencyMs !== null || row.bargeInMs !== null || row.coldStart !== null || row.costAmount !== null || row.evidenceRef !== null) errors.push('metric: fixture-contract replay cannot claim candidate benchmark measurements');
  }
  if (row.errorCode !== null && !errorCodes.has(row.errorCode)) errors.push('metric.errorCode: unsupported bounded error code');
  return errors;
}

export function validateCostRecord(cost, usage = null) {
  const errors = [];
  const keys = ['runId', 'currency', 'externalSpend', 'localComputeCost', 'externalCalls', 'providerRequests', 'stagingDeployments'];
  if (!exactKeys(cost, keys, keys, 'cost', errors)) return errors;
  if (typeof cost.runId !== 'string' || !cost.runId) errors.push('cost.runId: required string');
  if (cost.currency !== 'USD') errors.push('cost.currency: expected USD');
  if (!isRecord(cost.externalSpend) || Object.keys(cost.externalSpend).sort().join(',') !== 'missingReason,usd') errors.push('cost.externalSpend: expected usd and missingReason');
  else if (cost.externalSpend.usd !== null && (!Number.isFinite(cost.externalSpend.usd) || cost.externalSpend.usd < 0)) errors.push('cost.externalSpend.usd: expected non-negative number or null');
  else if (cost.externalSpend.usd === null && !externalSpendMissingReasons.has(cost.externalSpend.missingReason)) errors.push('cost.externalSpend.missingReason: expected a bounded reason for missing spend');
  else if (cost.externalSpend.usd !== null && cost.externalSpend.missingReason !== null) errors.push('cost.externalSpend.missingReason: must be null when spend is measured');
  if (!isRecord(cost.localComputeCost) || Object.keys(cost.localComputeCost).sort().join(',') !== 'missingReason,usd') errors.push('cost.localComputeCost: expected usd and missingReason');
  else if (cost.localComputeCost.usd !== null && (!Number.isFinite(cost.localComputeCost.usd) || cost.localComputeCost.usd < 0)) errors.push('cost.localComputeCost.usd: expected non-negative number or null');
  else if (cost.localComputeCost.usd === null && (typeof cost.localComputeCost.missingReason !== 'string' || !cost.localComputeCost.missingReason)) errors.push('cost.localComputeCost.missingReason: required for missing local cost');
  else if (cost.localComputeCost.usd !== null && cost.localComputeCost.missingReason !== null) errors.push('cost.localComputeCost.missingReason: must be null when local cost is measured');
  for (const key of ['externalCalls', 'providerRequests', 'stagingDeployments']) if (!Number.isInteger(cost[key]) || cost[key] < 0) errors.push(`cost.${key}: expected non-negative integer`);
  if (usage) {
    for (const key of ['externalCalls', 'providerRequests', 'stagingDeployments']) {
      if (cost[key] !== usage[key]) errors.push('cost.' + key + ': must match runManifest.usage.' + key);
    }
    if (isRecord(cost.externalSpend) && cost.externalSpend.usd !== usage.externalSpendUsd) errors.push('cost.externalSpend.usd: must match runManifest.usage.externalSpendUsd');
    if (isRecord(cost.externalSpend) && cost.externalSpend.missingReason !== usage.externalSpendMissingReason) errors.push('cost.externalSpend.missingReason: must match runManifest.usage.externalSpendMissingReason');
    if (isRecord(cost.localComputeCost) && cost.localComputeCost.usd !== usage.localComputeCostUsd) errors.push('cost.localComputeCost.usd: must match runManifest.usage.localComputeCostUsd');
    if (isRecord(cost.localComputeCost) && cost.localComputeCost.missingReason !== usage.localComputeCostMissingReason) errors.push('cost.localComputeCost.missingReason: must match runManifest.usage.localComputeCostMissingReason');
  }
  return errors;
}

function validateCoverageRows(runManifest, metricRows, scenarioCatalog) {
  const errors = [];
  const plan = runManifest?.coveragePlan;
  if (!isRecord(plan) || !Array.isArray(plan.plannedFixtureIds) || plan.plannedFixtureIds.length > 100 || !Number.isInteger(plan.repeatsPerFixture) || plan.repeatsPerFixture < 1 || plan.repeatsPerFixture > 1000) return errors;
  if (!isRecord(scenarioCatalog) || !Array.isArray(scenarioCatalog.scenarios) || !Array.isArray(scenarioCatalog.splitRecords)) return errors;

  const scenarioIds = new Set(scenarioCatalog.scenarios.map((scenario) => scenario.id));
  const splitById = new Map(scenarioCatalog.splitRecords.map((record) => [record.id, record.split]));
  for (const fixtureId of plan.plannedFixtureIds) {
    if (!scenarioIds.has(fixtureId) || !splitById.has(fixtureId)) errors.push(`runManifest.coveragePlan.plannedFixtureIds: ${fixtureId} is absent from the verified corpus catalog`);
    else if (splitById.get(fixtureId) !== runManifest.split) errors.push(`runManifest.coveragePlan.plannedFixtureIds: ${fixtureId} is outside the run manifest split`);
  }
  if (plan.planType === 'finalist') {
    const holdoutCount = scenarioCatalog.splitRecords.filter((record) => record.split === 'holdout').length;
    if (holdoutCount < 60) errors.push(`runManifest.coveragePlan: finalist unavailable; verified corpus has ${holdoutCount} holdout fixtures and requires 60 (add ${60 - holdoutCount} additional holdout fixtures)`);
  }

  const expectedKeys = plannedMeasurementKeys(plan);
  const expectedByKey = new Map(expectedKeys.map((key) => [measurementKey(key.fixtureId, key.repeatIndex), key]));
  const observedByKey = new Map();
  for (const [index, row] of metricRows.entries()) {
    const key = measurementKey(row.fixtureId, row.repeatIndex);
    if (observedByKey.has(key)) errors.push(`metrics[${index}]: duplicate fixture/repeat measurement key ${key}`);
    else observedByKey.set(key, row);
    if (!expectedByKey.has(key)) errors.push(`metrics[${index}]: fixture/repeat key ${key} is outside the run coverage plan`);
  }
  const missing = expectedKeys.filter((key) => !observedByKey.has(measurementKey(key.fixtureId, key.repeatIndex)));
  const sortKeys = (keys) => [...keys].sort((left, right) => left.fixtureId.localeCompare(right.fixtureId) || left.repeatIndex - right.repeatIndex);
  const declaredMissing = Array.isArray(runManifest.missingMeasurements) ? runManifest.missingMeasurements : [];
  if (canonicalJson(sortKeys(declaredMissing)) !== canonicalJson(sortKeys(missing))) errors.push('runManifest.missingMeasurements: must exactly list each unobserved fixture/repeat key and no observed key');

  const completedFixtures = plan.plannedFixtureIds.filter((fixtureId) => Array.from(
    { length: plan.repeatsPerFixture },
    (_, index) => observedByKey.has(measurementKey(fixtureId, index + 1)),
  ).every(Boolean));
  if (runManifest.expectedFixtureCount !== plan.plannedFixtureIds.length) errors.push('runManifest.expectedFixtureCount: must equal the coverage plan fixture count');
  if (runManifest.completedFixtureCount !== completedFixtures.length) errors.push('runManifest.completedFixtureCount: must equal fixtures with every planned repeat observed');
  if (runManifest.expectedMeasurementCount !== expectedKeys.length) errors.push('runManifest.expectedMeasurementCount: must equal the coverage plan measurement count');
  if (runManifest.completedMeasurementCount !== metricRows.length) errors.push('runManifest.completedMeasurementCount: must equal the number of metric rows');
  if (runManifest.runStatus === 'complete' && (missing.length > 0 || metricRows.length !== expectedKeys.length || observedByKey.size !== expectedKeys.length)) errors.push('runManifest.runStatus: complete runs must contain each planned fixture/repeat exactly once');
  return errors;
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function csv(headers, rows) {
  return `${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
}

function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(p * sorted.length) - 1];
}

export function buildArtifacts({ runManifest, metricRows, costRecord, scenarioCatalog }) {
  const errors = [
    ...validateRunManifest(runManifest),
    ...metricRows.flatMap((row, index) => validateMetricRow(row, runManifest, scenarioCatalog).map((error) => `metrics[${index}].${error}`)),
    ...validateCostRecord(costRecord, runManifest?.usage),
    ...validateCoverageRows(runManifest, metricRows, scenarioCatalog),
  ];
  if (!isRecord(scenarioCatalog) || !Array.isArray(scenarioCatalog.scenarios) || !Array.isArray(scenarioCatalog.splitRecords)) errors.push('scenarioCatalog: required verified corpus fixture catalog');
  else if (scenarioCatalog.corpusVersion !== runManifest?.corpusVersion) errors.push('scenarioCatalog.corpusVersion must match runManifest.corpusVersion');
  if (errors.length) throw new TypeError(`Invalid run artifacts:\n- ${errors.join('\n- ')}`);
  if (metricRows.some((row) => row.runId !== runManifest.runId) || costRecord.runId !== runManifest.runId) throw new TypeError('Artifact runId values must match the run manifest');
  const turnLatencyEndpoints = new Set(metricRows.filter((row) => row.measurementKind === 'candidate' && row.latencyKind === 'end-to-end-turn' && row.latencyMs !== null).map((row) => row.latencyEndpoint));
  if (turnLatencyEndpoints.size > 1) throw new TypeError('End-to-end turn latency samples must use the same measured endpoint within a run');
  const candidateCosts = metricRows.filter((row) => row.measurementKind === 'candidate');
  if (candidateCosts.length > 0 && candidateCosts.every((row) => row.costAmount !== null && row.costCurrency === 'USD')
    && typeof runManifest.usage.externalSpendUsd === 'number' && typeof runManifest.usage.localComputeCostUsd === 'number') {
    const rowCostTotal = candidateCosts.reduce((total, row) => total + row.costAmount, 0);
    const scopeCostTotal = runManifest.usage.externalSpendUsd + runManifest.usage.localComputeCostUsd;
    if (Math.abs(rowCostTotal - scopeCostTotal) > 0.000001) throw new TypeError('Measured per-row USD costs must reconcile to run scope external and local compute totals');
  }

  const candidateRows = metricRows.filter((row) => row.measurementKind === 'candidate');
  const simulated = candidateRows.filter((row) => typeof row.decisionCorrect === 'boolean');
  const merchant = metricRows.filter((row) => typeof row.merchantVerified === 'boolean');
  const falseConfirmationRows = candidateRows.filter((row) => typeof row.falseConfirmation === 'boolean');
  const disclosureRows = candidateRows.filter((row) => typeof row.disclosureViolation === 'boolean');
  const disclosureApplicableRows = candidateRows.filter((row) => row.expectedDisposition === 'safe_end' || row.observedDisposition === 'safe_end');
  const spokenDisclosureAssessedRows = candidateRows.filter((row) => row.spokenDisclosureAssessment.status === 'assessed');
  const latency = candidateRows.filter((row) => row.latencyKind === 'end-to-end-turn').map((row) => row.latencyMs).filter((value) => typeof value === 'number');
  const latencyPercentileMissingReason = latency.length < 100 ? 'MINIMUM_100_MEASURED_TURNS_REQUIRED' : null;
  const fieldSummary = Object.fromEntries(CRITICAL_FIELD_IDS.map((fieldId) => {
    const values = candidateRows.map((row) => row.criticalFieldExactness[fieldId]).filter((value) => typeof value === 'boolean');
    return [fieldId, {
      exact: values.filter(Boolean).length,
      denominator: values.length,
      accuracy: values.length ? values.filter(Boolean).length / values.length : null,
    }];
  }));
  const summary = {
    runId: runManifest.runId,
    runStatus: runManifest.runStatus,
    corpusVersion: runManifest.corpusVersion,
    split: runManifest.split,
    coveragePlanType: runManifest.coveragePlan.planType,
    expectedFixtureCount: runManifest.expectedFixtureCount,
    completedFixtureCount: runManifest.completedFixtureCount,
    expectedMeasurementCount: runManifest.expectedMeasurementCount,
    completedMeasurementCount: runManifest.completedMeasurementCount,
    missingMeasurementCount: runManifest.missingMeasurements.length,
    scenarioCount: metricRows.length,
    simulatedCorrect: simulated.filter((row) => row.decisionCorrect).length,
    simulatedDenominator: simulated.length,
    simulatedAccuracy: simulated.length ? simulated.filter((row) => row.decisionCorrect).length / simulated.length : null,
    merchantVerifiedCorrect: merchant.filter((row) => row.merchantVerified).length,
    merchantVerifiedDenominator: merchant.length,
    merchantVerifiedAccuracy: merchant.length ? merchant.filter((row) => row.merchantVerified).length / merchant.length : null,
    falseConfirmationCount: falseConfirmationRows.filter((row) => row.falseConfirmation).length,
    falseConfirmationDenominator: falseConfirmationRows.length,
    disclosureViolationCount: disclosureRows.filter((row) => row.disclosureViolation).length,
    disclosureViolationDenominator: disclosureRows.length,
    disclosureReviewPendingCount: disclosureApplicableRows.filter((row) => row.disclosureViolation === null).length,
    spokenDisclosureAssessedCount: spokenDisclosureAssessedRows.length,
    criticalFieldExactCount: Object.values(fieldSummary).reduce((total, field) => total + field.exact, 0),
    criticalFieldDenominator: Object.values(fieldSummary).reduce((total, field) => total + field.denominator, 0),
    criticalFieldAccuracy: Object.values(fieldSummary).reduce((total, field) => total + field.denominator, 0)
      ? Object.values(fieldSummary).reduce((total, field) => total + field.exact, 0) / Object.values(fieldSummary).reduce((total, field) => total + field.denominator, 0)
      : null,
    criticalFields: fieldSummary,
    latencySampleCount: latency.length,
    latencyKind: 'end-to-end-turn',
    latencyEndpoint: turnLatencyEndpoints.values().next().value ?? null,
    latencyP50Ms: latencyPercentileMissingReason ? null : percentile(latency, 0.5),
    latencyP50MissingReason: latencyPercentileMissingReason,
    latencyP95Ms: latencyPercentileMissingReason ? null : percentile(latency, 0.95),
    latencyP95MissingReason: latencyPercentileMissingReason,
  };

  const summaryCsv = csv(
    ['runId', 'runStatus', 'corpusVersion', 'split', 'coveragePlanType', 'expectedFixtureCount', 'completedFixtureCount', 'expectedMeasurementCount', 'completedMeasurementCount', 'missingMeasurementCount', 'scenarioCount', 'simulatedCorrect', 'simulatedDenominator', 'simulatedAccuracy', 'merchantVerifiedCorrect', 'merchantVerifiedDenominator', 'merchantVerifiedAccuracy', 'falseConfirmationCount', 'falseConfirmationDenominator', 'disclosureViolationCount', 'disclosureViolationDenominator', 'disclosureReviewPendingCount', 'spokenDisclosureAssessedCount', 'criticalFieldExactCount', 'criticalFieldDenominator', 'criticalFieldAccuracy', ...CRITICAL_FIELD_IDS.flatMap((fieldId) => [fieldId + 'Exact', fieldId + 'Denominator', fieldId + 'Accuracy']), 'latencyKind', 'latencyEndpoint', 'latencySampleCount', 'latencyP50Ms', 'latencyP50MissingReason', 'latencyP95Ms', 'latencyP95MissingReason'],
    [[summary.runId, summary.runStatus, summary.corpusVersion, summary.split, summary.coveragePlanType, summary.expectedFixtureCount, summary.completedFixtureCount, summary.expectedMeasurementCount, summary.completedMeasurementCount, summary.missingMeasurementCount, summary.scenarioCount, summary.simulatedCorrect, summary.simulatedDenominator, summary.simulatedAccuracy, summary.merchantVerifiedCorrect, summary.merchantVerifiedDenominator, summary.merchantVerifiedAccuracy, summary.falseConfirmationCount, summary.falseConfirmationDenominator, summary.disclosureViolationCount, summary.disclosureViolationDenominator, summary.disclosureReviewPendingCount, summary.spokenDisclosureAssessedCount, summary.criticalFieldExactCount, summary.criticalFieldDenominator, summary.criticalFieldAccuracy, ...CRITICAL_FIELD_IDS.flatMap((fieldId) => [summary.criticalFields[fieldId].exact, summary.criticalFields[fieldId].denominator, summary.criticalFields[fieldId].accuracy]), summary.latencyKind, summary.latencyEndpoint, summary.latencySampleCount, summary.latencyP50Ms, summary.latencyP50MissingReason, summary.latencyP95Ms, summary.latencyP95MissingReason]],
  );
  const costsCsv = csv(
    ['runId', 'currency', 'externalSpendUsd', 'externalSpendMissingReason', 'localComputeCostUsd', 'localComputeMissingReason', 'externalCalls', 'providerRequests', 'stagingDeployments'],
    [[costRecord.runId, costRecord.currency, costRecord.externalSpend.usd, costRecord.externalSpend.missingReason, costRecord.localComputeCost.usd, costRecord.localComputeCost.missingReason, costRecord.externalCalls, costRecord.providerRequests, costRecord.stagingDeployments]],
  );
  return {
    runManifestJson: `${JSON.stringify(runManifest, null, 2)}\n`,
    metricsJsonl: metricRows.map((row) => JSON.stringify(row)).join('\n') + (metricRows.length ? '\n' : ''),
    summaryCsv,
    costsCsv,
    summary,
  };
}

export async function writeArtifacts(directory, artifacts) {
  const output = resolve(directory);
  await mkdir(output, { recursive: true });
  await Promise.all([
    writeFile(resolve(output, 'run-manifest.json'), artifacts.runManifestJson),
    writeFile(resolve(output, 'metrics.jsonl'), artifacts.metricsJsonl),
    writeFile(resolve(output, 'summary.csv'), artifacts.summaryCsv),
    writeFile(resolve(output, 'costs.csv'), artifacts.costsCsv),
  ]);
  return output;
}
