import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CRITICAL_FIELD_IDS } from './metrics.mjs';
import { validateRunManifest } from './artifact-manifest-validation.mjs';
import { isRecord } from './artifact-manifest-validation.mjs';
import { validateCostRecord, validateMetricRow } from './artifact-row-validation.mjs';
import { validateCoverageRows } from './artifact-coverage-validation.mjs';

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
