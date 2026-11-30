import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCanRunG0, parseG0Record } from './approval.mjs';
import { buildArtifacts } from './artifacts.mjs';
import { createMetricRow, expectedObservedFieldsForToolReplay } from './metrics.mjs';
import { createToolset } from './tools.mjs';
import { assertCorpusVersions, assertSplitManifest, buildCorpusLock, buildSplitManifest, compareCanonical, readJson, readSourceBytes } from '@djaveb/experiment-fixtures/corpus';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export function replayScenarioContract(scenario, toolset) {
  const lookup = toolset.get_order({ orderId: scenario.orderId });
  if (!lookup.ok) return { ok: false, error: lookup.error };

  const expected = scenario.expectedOutcome;
  const decision = {
    schemaVersion: 1,
    orderId: scenario.orderId,
    disposition: expected.disposition,
  };
  if (expected.disposition === 'confirm') {
    decision.explicitConfirmation = true;
    decision.criticalFields = expected.criticalFields;
  } else if (expected.disposition === 'correct') {
    decision.proposedChanges = expected.proposedChanges;
  } else if (expected.disposition === 'cancel') {
    decision.explicitConfirmation = true;
  } else if (['clarify', 'abstain', 'safe_end'].includes(expected.disposition)) {
    decision.reason = expected.abstainReason;
  }

  const result = toolset.submit_decision(decision);
  if (!result.ok) return { ok: false, error: result.error };
  if (result.disposition !== expected.disposition) return { ok: false, error: 'CONTRACT_MISMATCH' };
  if (expected.disposition === 'correct') {
    const proposed = [...(result.proposedFields ?? [])].sort();
    const expectedChanges = Object.keys(expected.proposedChanges ?? {}).sort();
    if (proposed.join(',') !== expectedChanges.join(',')) return { ok: false, error: 'CONTRACT_MISMATCH' };
  }
  const safeEndingDisposition = ['cancel', 'safe_end'].includes(result.disposition);
  if (expected.safeEnd !== safeEndingDisposition) return { ok: false, error: 'CONTRACT_MISMATCH' };

  return {
    ok: true,
    error: null,
    observedOutcome: {
      disposition: result.disposition,
      criticalFields: expectedObservedFieldsForToolReplay(scenario),
    },
  };
}

export async function runFixtureSmoke({ split = 'development', limit = null, outputDirectory = null } = {}) {
  const g0Markdown = await readFile(resolve(repoRoot, 'docs/benchmark/g0-approval.md'), 'utf8');
  const g0Record = parseG0Record(g0Markdown);
  assertCanRunG0(g0Record, split);

  const ordersCollection = await readJson('data/orders.json');
  const scenarioCollection = await readJson('data/scenarios.json');
  const audioManifest = await readJson('audio/manifest.json');
  const splitManifest = await readJson('split-manifest.json');
  const corpusLock = await readJson('corpus-lock.json');
  assertCorpusVersions({ ordersCollection, scenarioCollection, audioManifest, splitManifest, corpusLock });
  assertSplitManifest(splitManifest, scenarioCollection);
  const audioBytesByPath = new Map();
  for (const fixture of audioManifest.fixtures) audioBytesByPath.set(fixture.path, await readSourceBytes(fixture.path));
  const expectedLock = await buildCorpusLock({ ordersCollection, scenarioCollection, audioManifest, splitManifest: buildSplitManifest(scenarioCollection.scenarios), audioBytesByPath });
  if (!compareCanonical(corpusLock, expectedLock.lock)) throw new Error('Corpus lock verification failed; refusing to create run artifacts');
  const selectedIds = new Set(splitManifest.scenarioRecords.filter((record) => record.split === split).map((record) => record.id));
  const allScenarios = scenarioCollection.scenarios.filter((scenario) => selectedIds.has(scenario.id));
  let scenarios = allScenarios;
  if (limit !== null) {
    if (!Number.isInteger(limit) || limit < 1) throw new TypeError('limit must be a positive integer');
    scenarios = scenarios.slice(0, limit);
  }
  if (scenarios.length === 0) throw new Error(`No scenarios available for split ${split}`);

  const toolset = createToolset(ordersCollection);
  const runId = `d04-run-${Date.now().toString(36)}`;
  const candidateId = 'fixture-contract-smoke-no-agent';
  const benchmarkContext = { providerVersions: {}, transport: null, networkProfile: null, routeId: null, missingReason: 'NOT_A_CANDIDATE_RUN' };
  const metrics = scenarios.map((scenario) => {
    const replay = replayScenarioContract(scenario, toolset);
    if (!replay.ok) throw new Error(`Fixture contract replay failed for ${scenario.id}: ${replay.error}`);
    return createMetricRow({
      runId,
      repeatIndex: 1,
      scenario,
      observedOutcome: replay.observedOutcome,
      measurementKind: 'fixture-contract',
      candidateId,
      benchmarkContext,
      errorCode: 'NO_ERROR',
    });
  });
  const runManifest = {
    schemaVersion: 2,
    runId,
    runKind: 'fixture-contract',
    runStatus: scenarios.length === allScenarios.length ? 'complete' : 'incomplete',
    incompleteReason: scenarios.length === allScenarios.length ? null : 'smoke-run-stopped-at-explicit-limit',
    coveragePlan: { schemaVersion: 1, planType: 'fixture-smoke', plannedFixtureIds: allScenarios.map((scenario) => scenario.id), repeatsPerFixture: 1 },
    expectedFixtureCount: allScenarios.length,
    completedFixtureCount: scenarios.length,
    expectedMeasurementCount: allScenarios.length,
    completedMeasurementCount: metrics.length,
    missingMeasurements: allScenarios.slice(scenarios.length).map((scenario) => ({ fixtureId: scenario.id, repeatIndex: 1 })),
    corpusVersion: corpusLock.corpusVersion,
    split,
    candidateId,
    createdAt: new Date().toISOString(),
    environment: { runtime: process.version, platform: process.platform },
    benchmarkContext,
    spokenDisclosureReviewApprovalReference: null,
    dataClassification: 'synthetic',
    approvalEvidence: {
      activityId: g0Record.scopeId,
      approvalReference: g0Record.approvalReference,
      approver: g0Record.approver,
      authority: g0Record.authority,
      approvedAt: g0Record.approvedAt,
      expiresAt: g0Record.expiresAt,
      approvedSplit: g0Record.approvedSplit,
      permittedRoutes: [],
      permittedProviders: [],
      limits: {
        externalCalls: g0Record.limits.externalCalls,
        providerRequests: g0Record.limits.providerRequests,
        stagingDeployments: g0Record.limits.stagingDeployments,
        externalSpendUsd: g0Record.limits.externalSpendUsd,
        localComputeCostUsd: null,
      },
    },
    usage: {
      externalCalls: 0,
      providerRequests: 0,
      stagingDeployments: 0,
      externalSpendUsd: 0,
      externalSpendMissingReason: null,
      localComputeCostUsd: null,
      localComputeCostMissingReason: 'not-metered',
    },
  };
  const artifacts = buildArtifacts({
    runManifest,
    metricRows: metrics,
    costRecord: {
      runId,
      currency: 'USD',
      externalSpend: { usd: 0, missingReason: null },
      localComputeCost: { usd: null, missingReason: 'not-metered' },
      externalCalls: 0,
      providerRequests: 0,
      stagingDeployments: 0,
    },
    scenarioCatalog: { corpusVersion: corpusLock.corpusVersion, scenarios: scenarioCollection.scenarios, splitRecords: splitManifest.scenarioRecords },
  });
  if (outputDirectory) {
    const { writeArtifacts } = await import('./artifacts.mjs');
    await writeArtifacts(outputDirectory, artifacts);
  }
  return { runManifest, metrics, artifacts };
}
