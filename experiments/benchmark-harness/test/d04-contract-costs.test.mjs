import { test } from 'node:test';
import { scenarioCollection, developmentFixtureIds, buildArtifacts, validManifest, costRecord, syntheticProviderAuthorization, candidateRow, assert, validateMetricRow, validateRunManifest } from './d04-contract-support.mjs';

test('cost artifacts must match run scope and incomplete runs remain explicit', () => {
  const scenario = scenarioCollection.scenarios.find((item) => item.expectedOutcome.disposition === 'confirm');
  const row = candidateRow(scenario, { disposition: 'confirm', criticalFields: scenario.expectedOutcome.criticalFields });
  const inconsistentCosts = costRecord({ externalCalls: 1 });
  const otherScenario = scenarioCollection.scenarios.find((item) => item.id !== scenario.id);
  assert.throws(() => buildArtifacts({ runManifest: validManifest(), metricRows: [row, candidateRow(otherScenario, null)], costRecord: inconsistentCosts }), /must match runManifest.usage.externalCalls/);

  const incompleteCoveragePlan = { schemaVersion: 1, planType: 'screening', plannedFixtureIds: [row.fixtureId, ...developmentFixtureIds.filter((fixtureId) => fixtureId !== row.fixtureId).slice(0, 9)], repeatsPerFixture: 3 };
  const incompleteManifest = validManifest({ runStatus: 'incomplete', incompleteReason: 'test-stop' });
  const incompleteArtifacts = buildArtifacts({
    runManifest: incompleteManifest,
    coveragePlan: incompleteCoveragePlan,
    metricRows: [row],
    costRecord: costRecord(),
  });
  assert.equal(incompleteArtifacts.summary.runStatus, 'incomplete');
  assert.equal(incompleteArtifacts.summary.expectedFixtureCount, 10);
  assert.equal(incompleteArtifacts.summary.completedFixtureCount, 0);
  assert.equal(incompleteArtifacts.summary.expectedMeasurementCount, 30);
  assert.equal(incompleteArtifacts.summary.completedMeasurementCount, 1);
  const smokeMissingKeys = JSON.parse(incompleteArtifacts.runManifestJson).missingMeasurements;
  assert.equal(smokeMissingKeys.length, 29);
  assert.ok(smokeMissingKeys.some((key) => key.fixtureId === incompleteCoveragePlan.plannedFixtureIds[0] && key.repeatIndex === 2));
  assert.match(validateRunManifest(validManifest({ usage: { ...validManifest().usage, externalCalls: 1 } })).join('\n'), /nonzero usage requires separately documented activity-specific approval evidence/);
  assert.match(validateMetricRow({ ...row, transcript: 'private text' }).join('\n'), /unknown field/);

  const meteredUsage = { ...validManifest().usage, localComputeCostUsd: 0, localComputeCostMissingReason: null };
  const measuredRows = [candidateRow(scenario, { disposition: 'confirm', criticalFields: scenario.expectedOutcome.criticalFields }, { costCurrency: 'USD', costAmount: 0 })];
  const measuredCost = costRecord({ localComputeCost: { usd: 0, missingReason: null } });
  const measuredManifest = validManifest({ approvalEvidence: syntheticProviderAuthorization(), usage: meteredUsage });
  assert.deepEqual(validateRunManifest(measuredManifest), []);
  assert.equal(buildArtifacts({ runManifest: measuredManifest, metricRows: measuredRows, costRecord: measuredCost }).summary.scenarioCount, 1);
  assert.throws(() => buildArtifacts({
    runManifest: measuredManifest,
    metricRows: [candidateRow(scenario, { disposition: 'confirm', criticalFields: scenario.expectedOutcome.criticalFields }, { costCurrency: 'USD', costAmount: 1 })],
    costRecord: measuredCost,
  }), /must reconcile to run scope/);
});
