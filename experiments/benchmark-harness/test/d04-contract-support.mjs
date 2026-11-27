import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAudioFixtures } from '@djaveb/experiment-fixtures/audio';
import { assertCorpusVersions, assertSplitManifest, compareCanonical, readJson } from '@djaveb/experiment-fixtures/corpus';
import { validateCorpus, validateOrder, validateOutcome, validateScenario } from '@djaveb/experiment-fixtures/validation';
import { assertCanRunG0, parseG0Record, validateG0Record } from '../src/approval.mjs';
import { buildArtifacts as buildArtifactBundle, validateCostRecord, validateMetricRow, validateRunManifest } from '../src/artifacts.mjs';
import { createMetricRow, expectedCriticalFields } from '../src/metrics.mjs';
import { replayScenarioContract } from '../src/runner.mjs';
import { createToolset } from '../src/tools.mjs';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const fixturesRoot = resolve(root, 'experiments/fixtures');
export const harnessRoot = resolve(root, 'experiments/benchmark-harness');
export const orders = await readJson('data/orders.json');
export const scenarioCollection = await readJson('data/scenarios.json');
export const splitCatalog = await readJson('split-manifest.json');
export const verifiedScenarioCatalog = { corpusVersion: scenarioCollection.corpusVersion, scenarios: scenarioCollection.scenarios, splitRecords: splitCatalog.scenarioRecords };
export const developmentFixtureIds = splitCatalog.scenarioRecords.filter((record) => record.split === 'development').map((record) => record.id);

export function coverageMetadata(plan, metricRows) {
  const expected = plan.plannedFixtureIds.flatMap((fixtureId) => Array.from({ length: plan.repeatsPerFixture }, (_, index) => ({ fixtureId, repeatIndex: index + 1 })));
  const observed = new Set(metricRows.map((row) => `${row.fixtureId}#${row.repeatIndex}`));
  const missingMeasurements = expected.filter((item) => !observed.has(`${item.fixtureId}#${item.repeatIndex}`));
  const completedFixtureCount = plan.plannedFixtureIds.filter((fixtureId) => Array.from({ length: plan.repeatsPerFixture }, (_, index) => observed.has(`${fixtureId}#${index + 1}`)).every(Boolean)).length;
  return {
    coveragePlan: plan,
    expectedFixtureCount: plan.plannedFixtureIds.length,
    completedFixtureCount,
    expectedMeasurementCount: expected.length,
    completedMeasurementCount: metricRows.length,
    missingMeasurements,
  };
}

export function buildArtifacts(options) {
  const metricRows = options.metricRows ?? [];
  const uniqueFixtureIds = [...new Set(metricRows.map((row) => row.fixtureId))];
  const repeatsPerFixture = Math.max(3, ...metricRows.map((row) => row.repeatIndex ?? 1));
  const split = options.runManifest.split;
  const planType = split === 'holdout' ? 'finalist' : 'screening';
  const splitFixtureIds = splitCatalog.scenarioRecords.filter((record) => record.split === split).map((record) => record.id);
  const plannedFixtureIds = [...new Set([...uniqueFixtureIds, ...splitFixtureIds])].slice(0, split === 'holdout' ? 60 : Math.max(10, uniqueFixtureIds.length));
  const plan = options.coveragePlan ?? { schemaVersion: 1, planType, plannedFixtureIds, repeatsPerFixture };
  const metadata = coverageMetadata(plan, metricRows);
  const runManifest = { ...options.runManifest, ...metadata };
  if (!options.coveragePlan && runManifest.runStatus === 'complete' && metadata.missingMeasurements.length > 0) {
    runManifest.runStatus = 'incomplete';
    runManifest.incompleteReason ??= 'test-helper-partial-coverage';
  }
  return buildArtifactBundle({ scenarioCatalog: verifiedScenarioCatalog, ...options, runManifest });
}

export function validManifest(overrides = {}) {
  return {
    schemaVersion: 2,
    runId: 'd04-run-test-001',
    runKind: 'benchmark',
    runStatus: 'complete',
    incompleteReason: null,
    coveragePlan: { schemaVersion: 1, planType: 'screening', plannedFixtureIds: developmentFixtureIds.slice(0, 10), repeatsPerFixture: 3 },
    expectedFixtureCount: 10,
    completedFixtureCount: 10,
    expectedMeasurementCount: 30,
    completedMeasurementCount: 30,
    missingMeasurements: [],
    corpusVersion: orders.corpusVersion,
    split: 'development',
    candidateId: 'fixture-contract-unit-test',
    createdAt: '2026-11-25T12:00:00.000Z',
    environment: { runtime: 'node-test', platform: 'test' },
    benchmarkContext: { providerVersions: {}, transport: null, networkProfile: null, routeId: null, missingReason: 'BENCHMARK_CONTEXT_NOT_RECORDED' },
    spokenDisclosureReviewApprovalReference: null,
    dataClassification: 'synthetic',
    approvalEvidence: null,
    usage: { externalCalls: 0, providerRequests: 0, stagingDeployments: 0, externalSpendUsd: 0, externalSpendMissingReason: null, localComputeCostUsd: null, localComputeCostMissingReason: 'not-metered' },
    ...overrides,
  };
}

export function costRecord(overrides = {}) {
  return {
    runId: 'd04-run-test-001',
    currency: 'USD',
    externalSpend: { usd: 0, missingReason: null },
    localComputeCost: { usd: null, missingReason: 'not-metered' },
    externalCalls: 0,
    providerRequests: 0,
    stagingDeployments: 0,
    ...overrides,
  };
}

export function syntheticProviderAuthorization(overrides = {}) {
  return {
    activityId: 'synthetic-provider-benchmark',
    approvalReference: 'D03-WRITTEN-AUTH-001',
    approver: 'Authorized Product owner',
    authority: 'Written activity-specific test approval',
    approvedAt: '2026-11-25T10:00:00.000Z',
    expiresAt: '2026-11-27T10:00:00.000Z',
    approvedSplit: 'development',
    permittedRoutes: ['test-route'],
    permittedProviders: ['voiceProvider'],
    limits: { externalCalls: 2, providerRequests: 5, stagingDeployments: 1, externalSpendUsd: 2, localComputeCostUsd: 1 },
    ...overrides,
  };
}

export function candidateRow(scenario, observedOutcome, overrides = {}) {
  return createMetricRow({
    runId: 'd04-run-test-001',
    scenario,
    observedOutcome,
    measurementKind: 'candidate',
    candidateId: 'fixture-contract-unit-test',
    benchmarkContext: { providerVersions: {}, transport: null, networkProfile: null, routeId: null, missingReason: 'BENCHMARK_CONTEXT_NOT_RECORDED' },
    ...overrides,
  });
}


export { assert, readFile, readdir, resolve, dirname, fileURLToPath, generateAudioFixtures, assertCorpusVersions, assertSplitManifest, compareCanonical, readJson, validateCorpus, validateOrder, validateOutcome, validateScenario, assertCanRunG0, parseG0Record, validateG0Record, buildArtifactBundle, validateCostRecord, validateMetricRow, validateRunManifest, createMetricRow, expectedCriticalFields, replayScenarioContract, createToolset };
