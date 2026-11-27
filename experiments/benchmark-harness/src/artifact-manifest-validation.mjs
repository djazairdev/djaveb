import { MISSING_REASONS } from './metrics.mjs';
import { parseZonedTimestamp } from './approval.mjs';

const externalSpendMissingReasons = new Set(['PROVIDER_BILLING_PENDING', 'COST_SOURCE_UNAVAILABLE', 'EXTERNAL_COST_NOT_ATTRIBUTABLE']);
const fixtureIdPattern = /^D04-(ROUTINE|SAFETY)-[0-9]{3}$/;

export function measurementKey(fixtureId, repeatIndex) {
  return `${fixtureId}#${repeatIndex}`;
}

export function plannedMeasurementKeys(coveragePlan) {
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

export const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export function exactKeys(value, allowed, required, label, errors) {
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
