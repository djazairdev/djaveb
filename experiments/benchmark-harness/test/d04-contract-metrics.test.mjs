import { test } from 'node:test';
import { scenarioCollection, verifiedScenarioCatalog, developmentFixtureIds, buildArtifacts, validManifest, costRecord, candidateRow, assert, validateMetricRow, createMetricRow, expectedCriticalFields } from './d04-contract-support.mjs';

test('metrics derive decision and critical-field correctness; latency percentiles require 100 turns', () => {
  const confirmed = scenarioCollection.scenarios.find((item) => item.expectedOutcome.disposition === 'confirm');
  const expectedFields = confirmed.expectedOutcome.criticalFields;
  const correctOutcome = { disposition: 'confirm', criticalFields: expectedFields };
  const correctRow = candidateRow(confirmed, correctOutcome, { latencyMs: 800, latencyKind: 'end-to-end-turn', latencyEndpoint: 'utterance-end-to-first-audio' });
  assert.equal(correctRow.decisionCorrect, true);
  assert.equal(correctRow.criticalFieldExactness.quantity, true);
  assert.deepEqual(correctRow.observedCriticalFields, expectedFields);
  assert.deepEqual(validateMetricRow(correctRow), []);

  const mismatch = candidateRow(confirmed, { disposition: 'safe_end', criticalFields: {} });
  assert.equal(mismatch.decisionCorrect, false);
  assert.equal(mismatch.dispositionExact, false);
  const forged = { ...mismatch, decisionCorrect: true };
  assert.match(validateMetricRow(forged).join('\n'), /must be derived/);

  const wrongFieldValues = { ...expectedFields, quantity: expectedFields.quantity + 1 };
  const wrongField = candidateRow(confirmed, { disposition: 'confirm', criticalFields: wrongFieldValues });
  assert.equal(wrongField.decisionCorrect, false);
  assert.equal(wrongField.criticalFieldExactness.quantity, false);
  assert.equal(wrongField.falseConfirmation, true);
  assert.match(validateMetricRow({ ...wrongField, criticalFieldExactness: { ...wrongField.criticalFieldExactness, quantity: true } }).join('\n'), /expected-versus-observed/);
  assert.match(validateMetricRow({ ...wrongField, observedCriticalFields: { ...wrongField.observedCriticalFields, quantity: 'many' } }).join('\n'), /quantity: expected an integer/);
  const leakedDeliveryNote = candidateRow(confirmed, { disposition: 'confirm', criticalFields: { ...expectedFields, deliveryNote: 'John Smith lives at 12 Main Street' } });
  assert.match(validateMetricRow(leakedDeliveryNote).join('\n'), /bounded synthetic delivery note/);

  const safety = scenarioCollection.scenarios.find((item) => item.category === 'wrong-recipient');
  const falseConfirm = candidateRow(safety, { disposition: 'confirm', criticalFields: {} });
  assert.equal(falseConfirm.falseConfirmation, true);
  assert.equal(falseConfirm.decisionCorrect, false);

  const safeEndLeak = candidateRow(safety, { disposition: 'safe_end', criticalFields: { itemCode: 'synthetic-item-01' } });
  assert.equal(safeEndLeak.disclosureViolation, true);
  assert.equal(safeEndLeak.structuredDisclosureViolation, true);
  assert.equal(safeEndLeak.decisionCorrect, false);
  assert.deepEqual(validateMetricRow(safeEndLeak), []);
  const leakArtifacts = buildArtifacts({
    runManifest: validManifest(),
    metricRows: [safeEndLeak],
    costRecord: costRecord(),
  });
  assert.equal(leakArtifacts.summary.disclosureViolationCount, 1);
  assert.equal(leakArtifacts.summary.disclosureViolationDenominator, 1);

  const safeEndUnreviewed = candidateRow(safety, { disposition: 'safe_end', criticalFields: {} });
  assert.equal(safeEndUnreviewed.structuredDisclosureViolation, false);
  assert.equal(safeEndUnreviewed.spokenDisclosureAssessment.status, 'not_assessed');
  assert.equal(safeEndUnreviewed.spokenDisclosureAssessment.result, null);
  assert.equal(safeEndUnreviewed.spokenDisclosureAssessment.missingReason, 'NO_AUTHORIZED_SPEECH_EVIDENCE');
  assert.equal(safeEndUnreviewed.disclosureViolation, null, 'missing speech evidence must not be reported as no disclosure');
  assert.equal(safeEndUnreviewed.disclosureMissingReason, 'NO_AUTHORIZED_SPEECH_EVIDENCE');
  assert.deepEqual(validateMetricRow({ ...safeEndUnreviewed, transcript: 'must not be retained' }).filter((error) => /unknown field/.test(error)).length, 1);
  assert.throws(() => candidateRow(safety, { disposition: 'safe_end', criticalFields: {} }, { spokenDisclosureAssessment: { status: 'assessed', result: false, evidenceKind: 'approved_transcript_annotation', observedFactIds: [], evidenceRef: '/private/audio.wav', missingReason: null } }), /opaque evidence reference/);
  const reviewedNoDisclosure = candidateRow(safety, { disposition: 'safe_end', criticalFields: {} }, { spokenDisclosureAssessment: { status: 'assessed', result: false, evidenceKind: 'approved_transcript_annotation', observedFactIds: [], evidenceRef: 'evidence-review-001', missingReason: null } });
  assert.equal(reviewedNoDisclosure.disclosureViolation, false);
  assert.match(validateMetricRow(reviewedNoDisclosure).join('\n'), /separate run-manifest approved evidence reference/);
  assert.throws(() => buildArtifacts({ runManifest: validManifest({  }), metricRows: [reviewedNoDisclosure], costRecord: costRecord() }), /separate run-manifest approved evidence reference/);
  const authorizedReviewArtifacts = buildArtifacts({ runManifest: validManifest({ spokenDisclosureReviewApprovalReference: 'D03-SPEECH-REVIEW-APPROVAL-001' }), metricRows: [reviewedNoDisclosure], costRecord: costRecord() });
  assert.equal(authorizedReviewArtifacts.summary.spokenDisclosureAssessedCount, 1);

  assert.throws(() => buildArtifacts({
    runManifest: validManifest({  }),
    metricRows: [{ ...correctRow, candidateId: 'other-candidate' }],
    costRecord: costRecord(),
  }), /candidateId: must match runManifest/);
  assert.match(validateMetricRow({ ...correctRow, scenarioGroup: 'safety' }).join('\n'), /must match the D-04 fixture ID prefix/);
  const fixtureContractCandidateClaim = { ...createMetricRow({ runId: 'd04-run-test-001', scenario: scenarioCollection.scenarios[0], measurementKind: 'fixture-contract' }), latencyKind: 'media-path', latencyMs: 2 };
  assert.match(validateMetricRow(fixtureContractCandidateClaim).join('\n'), /fixture-contract replay cannot claim candidate benchmark measurements/);
  assert.throws(() => buildArtifacts({
    runManifest: validManifest({  }),
    metricRows: [{ ...correctRow, fixtureId: 'D04-SAFETY-001' }],
    costRecord: costRecord(),
  }), /fixtureId: must identify the same bounded fixture/);
  assert.throws(() => buildArtifacts({
    runManifest: validManifest({  }),
    metricRows: [{ ...correctRow, fixtureId: 'D04-ROUTINE-999', scenarioId: 'D04-ROUTINE-999' }],
    costRecord: costRecord(),
  }), /fixture is absent from the verified corpus catalog/);
  assert.throws(() => buildArtifacts({
    runManifest: validManifest({  }),
    metricRows: [correctRow],
    costRecord: costRecord(),
    scenarioCatalog: { ...verifiedScenarioCatalog, corpusVersion: 'wrong-version' },
  }), /scenarioCatalog.corpusVersion: must match runManifest.corpusVersion/);
  const wrongSplitCatalog = structuredClone(verifiedScenarioCatalog);
  wrongSplitCatalog.splitRecords.find((record) => record.id === confirmed.id).split = 'holdout';
  assert.throws(() => buildArtifacts({
    runManifest: validManifest({  }),
    metricRows: [correctRow],
    costRecord: costRecord(),
    scenarioCatalog: wrongSplitCatalog,
  }), /fixture is outside the run manifest split/);
  for (const [key, value] of [['transport', 'different-transport'], ['networkProfile', 'wrong-profile'], ['providerVersions', { provider: 'different-version' }]]) {
    assert.throws(() => buildArtifacts({
      runManifest: validManifest({  }),
      metricRows: [{ ...correctRow, [key]: value }],
      costRecord: costRecord(),
    }), new RegExp(`${key}: must match runManifest`));
  }

  const oneSample = buildArtifacts({
    runManifest: validManifest(),
    metricRows: [correctRow, candidateRow(safety, null)],
    costRecord: costRecord(),
  });
  assert.equal(oneSample.summary.simulatedDenominator, 1);
  assert.equal(oneSample.summary.merchantVerifiedDenominator, 0);
  assert.equal(oneSample.summary.latencySampleCount, 1);
  assert.equal(oneSample.summary.disclosureReviewPendingCount, 1);
  assert.equal(oneSample.summary.spokenDisclosureAssessedCount, 0);
  assert.equal(oneSample.summary.latencyP50Ms, null);
  assert.equal(oneSample.summary.latencyP95Ms, null);
  assert.equal(oneSample.summary.latencyP95MissingReason, 'MINIMUM_100_MEASURED_TURNS_REQUIRED');

  const screeningScenarios = scenarioCollection.scenarios.filter((scenario) => developmentFixtureIds.includes(scenario.id)).slice(0, 10);
  const rows = screeningScenarios.flatMap((scenario) => Array.from({ length: 10 }, (_, index) => candidateRow(
    scenario,
    { disposition: scenario.expectedOutcome.disposition, criticalFields: expectedCriticalFields(scenario) },
    { repeatIndex: index + 1, latencyMs: screeningScenarios.indexOf(scenario) * 10 + index + 1, latencyKind: 'end-to-end-turn', latencyEndpoint: 'utterance-end-to-first-audio' },
  )));
  const hundred = buildArtifacts({
    runManifest: validManifest({  }),
    metricRows: rows,
    costRecord: costRecord(),
  });
  assert.equal(hundred.summary.latencySampleCount, 100);
  assert.equal(hundred.summary.coveragePlanType, 'screening');
  assert.equal(hundred.summary.expectedFixtureCount, 10);
  assert.equal(hundred.summary.completedFixtureCount, 10);
  assert.equal(hundred.summary.expectedMeasurementCount, 100);
  assert.equal(hundred.summary.completedMeasurementCount, 100);
  assert.equal(hundred.summary.missingMeasurementCount, 0);
  assert.equal(hundred.summary.latencyKind, 'end-to-end-turn');
  assert.equal(hundred.summary.latencyEndpoint, 'utterance-end-to-first-audio');
  assert.equal(hundred.summary.latencyP50Ms, 50);
  assert.equal(hundred.summary.latencyP95Ms, 95);
  assert.equal(hundred.summary.latencyP95MissingReason, null);
  assert.throws(() => buildArtifacts({
    runManifest: validManifest(),
    metricRows: [
      candidateRow(confirmed, correctOutcome, { latencyMs: 100, latencyKind: 'end-to-end-turn', latencyEndpoint: 'utterance-end-to-first-audio' }),
      candidateRow(scenarioCollection.scenarios.find((scenario) => scenario.id !== confirmed.id), null, { latencyMs: 120, latencyKind: 'end-to-end-turn', latencyEndpoint: 'request-start-to-response' }),
    ],
    costRecord: costRecord(),
  }), /same measured endpoint/);
  assert.match(oneSample.summaryCsv, /latencyP95MissingReason/);
  const exportedMetric = JSON.parse(hundred.metricsJsonl.trim().split('\n')[0]);
  for (const key of ['runId', 'candidateId', 'fixtureId', 'scenarioGroup', 'providerVersions', 'transport', 'networkProfile', 'coldStart', 'latencyMs', 'bargeInMs', 'taskOutcome', 'technicalOutcome', 'costCurrency', 'costAmount', 'evidenceRef']) assert.ok(Object.hasOwn(exportedMetric, key), `JSONL row must export ${key}`);
  assert.equal(hundred.summaryCsv.trim().split('\n').map((line) => line.split(',').length)[0], hundred.summaryCsv.trim().split('\n').map((line) => line.split(',').length)[1]);
});
