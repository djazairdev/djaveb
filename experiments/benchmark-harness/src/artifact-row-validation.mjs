import { CRITICAL_FIELD_IDS, MISSING_REASONS, expectedCriticalFields, validateSpokenDisclosureAssessment } from './metrics.mjs';
import { exactKeys, isRecord } from './artifact-manifest-validation.mjs';
import { canonicalJson } from '@djaveb/experiment-fixtures/corpus';

const dispositions = new Set(['confirm', 'correct', 'cancel', 'clarify', 'abstain', 'safe_end']);
const externalSpendMissingReasons = new Set(['PROVIDER_BILLING_PENDING', 'COST_SOURCE_UNAVAILABLE', 'EXTERNAL_COST_NOT_ATTRIBUTABLE']);
const metricKeys = ['runId', 'repeatIndex', 'candidateId', 'fixtureId', 'scenarioId', 'scenarioGroup', 'measurementKind', 'providerVersions', 'transport', 'networkProfile', 'benchmarkContextMissingReason', 'expectedDisposition', 'observedDisposition', 'dispositionExact', 'expectedCriticalFields', 'observedCriticalFields', 'criticalFieldIds', 'criticalFieldExactness', 'criticalFieldMissingReason', 'structuredDisclosureViolation', 'structuredDisclosureMissingReason', 'spokenDisclosureAssessment', 'disclosureViolation', 'disclosureMissingReason', 'decisionCorrect', 'decisionMissingReason', 'falseConfirmation', 'falseConfirmationMissingReason', 'merchantVerified', 'merchantVerifiedMissingReason', 'latencyKind', 'latencyEndpoint', 'latencyMs', 'latencyMissingReason', 'coldStart', 'coldStartMissingReason', 'bargeInMs', 'bargeInMissingReason', 'taskOutcome', 'taskOutcomeMissingReason', 'technicalOutcome', 'technicalOutcomeMissingReason', 'costCurrency', 'costAmount', 'costMissingReason', 'evidenceRef', 'evidenceMissingReason', 'errorCode'];
const errorCodes = new Set(['ORDER_NOT_FOUND', 'INVALID_INPUT', 'CONTRACT_MISMATCH', 'NO_ERROR']);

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
