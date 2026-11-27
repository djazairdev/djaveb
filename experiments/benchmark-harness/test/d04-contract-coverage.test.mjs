import { test } from 'node:test';
import { scenarioCollection, splitCatalog, verifiedScenarioCatalog, developmentFixtureIds, coverageMetadata, buildArtifacts, validManifest, costRecord, candidateRow, buildArtifactBundle, assert, validateRunManifest, createMetricRow, expectedCriticalFields } from './d04-contract-support.mjs';

test('coverage plans enforce fixture/repeat uniqueness, exact missing keys, and PRD screening/finalist minima', () => {
  const developmentScenarios = scenarioCollection.scenarios.filter((scenario) => developmentFixtureIds.includes(scenario.id));
  const first = developmentScenarios[0];
  const second = developmentScenarios[1];
  const firstRow = candidateRow(first, { disposition: first.expectedOutcome.disposition, criticalFields: expectedCriticalFields(first) });
  const secondRow = candidateRow(second, null);
  const smokePlan = { schemaVersion: 1, planType: 'fixture-smoke', plannedFixtureIds: [first.id, second.id], repeatsPerFixture: 1 };
  const fixtureContractRows = [first, second].map((scenario) => createMetricRow({
    runId: 'd04-run-test-001',
    scenario,
    observedOutcome: { disposition: scenario.expectedOutcome.disposition, criticalFields: expectedCriticalFields(scenario) },
    measurementKind: 'fixture-contract',
    candidateId: 'fixture-contract-smoke-no-agent',
    benchmarkContext: { providerVersions: {}, transport: null, networkProfile: null, routeId: null, missingReason: 'NOT_A_CANDIDATE_RUN' },
  }));
  const fixtureSmoke = buildArtifacts({
    runManifest: validManifest({
      runKind: 'fixture-contract',
      candidateId: 'fixture-contract-smoke-no-agent',
      benchmarkContext: { providerVersions: {}, transport: null, networkProfile: null, routeId: null, missingReason: 'NOT_A_CANDIDATE_RUN' },
      ...coverageMetadata(smokePlan, fixtureContractRows),
    }),
    coveragePlan: smokePlan,
    metricRows: fixtureContractRows,
    costRecord: costRecord(),
  });
  assert.equal(fixtureSmoke.summary.coveragePlanType, 'fixture-smoke');
  assert.equal(fixtureSmoke.summary.completedMeasurementCount, 2);
  assert.match(validateRunManifest(validManifest({ ...coverageMetadata(smokePlan, []) })).join('\n'), /fixture-smoke plans require fixture-contract runs/);

  assert.throws(() => buildArtifacts({ runManifest: validManifest(), metricRows: [firstRow, firstRow], costRecord: costRecord() }), /duplicate fixture\/repeat measurement key/);
  assert.throws(() => buildArtifacts({
    runManifest: validManifest(),
    coveragePlan: { schemaVersion: 1, planType: 'fixture-smoke', plannedFixtureIds: [first.id], repeatsPerFixture: 1 },
    metricRows: [secondRow],
    costRecord: costRecord(),
  }), /fixture is outside the run coverage plan/);

  const partialPlan = { schemaVersion: 1, planType: 'screening', plannedFixtureIds: [first.id, second.id, ...developmentFixtureIds.filter((id) => id !== first.id && id !== second.id).slice(0, 8)], repeatsPerFixture: 3 };
  const partialManifest = { ...validManifest({ runStatus: 'incomplete', incompleteReason: 'stopped early' }), ...coverageMetadata(partialPlan, [firstRow]) };
  assert.deepEqual(validateRunManifest(partialManifest), [], 'incomplete attempted coverage with exact missing keys is valid');
  assert.match(validateRunManifest({ ...partialManifest, missingMeasurements: [] }).join('\n'), /incomplete and failed runs must report at least one unobserved measurement/);
  assert.match(validateRunManifest({ ...validManifest(), incompleteReason: 'stale reason' }).join('\n'), /must be null for complete runs/);
  assert.match(validateRunManifest({ ...partialManifest, runStatus: 'failed', missingMeasurements: [] }).join('\n'), /incomplete and failed runs must report at least one unobserved measurement/);
  partialManifest.missingMeasurements = [];
  assert.throws(() => buildArtifactBundle({ runManifest: partialManifest, metricRows: [firstRow], costRecord: costRecord(), scenarioCatalog: verifiedScenarioCatalog }), /must exactly list each unobserved fixture\/repeat key/);

  const falselyComplete = validManifest();
  assert.throws(() => buildArtifacts({ runManifest: falselyComplete, coveragePlan: partialPlan, metricRows: [firstRow], costRecord: costRecord() }), /complete runs|coverage plan/);

  const invalidScreening = { schemaVersion: 1, planType: 'screening', plannedFixtureIds: developmentFixtureIds.slice(0, 9), repeatsPerFixture: 3 };
  assert.match(validateRunManifest(validManifest(coverageMetadata(invalidScreening, []) )).join('\n'), /screening requires at least 10 development fixtures/);
  const insufficientRepeats = { schemaVersion: 1, planType: 'screening', plannedFixtureIds: developmentFixtureIds.slice(0, 10), repeatsPerFixture: 2 };
  assert.match(validateRunManifest(validManifest(coverageMetadata(insufficientRepeats, []) )).join('\n'), /screening requires at least 10 development fixtures and 3 repeats/);

  const holdoutIds = splitCatalog.scenarioRecords.filter((record) => record.split === 'holdout').map((record) => record.id);
  const unavailableFinalist = {
    schemaVersion: 1,
    planType: 'finalist',
    plannedFixtureIds: [...holdoutIds, ...Array.from({ length: 29 }, (_, index) => `D04-SAFETY-${900 + index}`)],
    repeatsPerFixture: 3,
  };
  const finalistManifest = validManifest({
    runStatus: 'incomplete',
    incompleteReason: 'holdout corpus does not meet finalist minimum',
    split: 'holdout',
    ...coverageMetadata(unavailableFinalist, []),
  });
  assert.throws(() => buildArtifactBundle({ runManifest: finalistManifest, metricRows: [], costRecord: costRecord(), scenarioCatalog: verifiedScenarioCatalog }), /finalist unavailable; verified corpus has 31 holdout fixtures and requires 60 \(add 29 additional holdout fixtures\)/);
});
