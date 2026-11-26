import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { generateAudioFixtures } from '../../fixtures/src/audio.mjs';
import { assertCorpusVersions, assertSplitManifest, compareCanonical, readJson } from '../../fixtures/src/corpus.mjs';
import { validateCorpus, validateOrder, validateOutcome, validateScenario } from '../../fixtures/src/validation.mjs';
import { assertCanRunG0, parseG0Record, validateG0Record } from '../src/approval.mjs';
import { buildArtifacts as buildArtifactBundle, validateCostRecord, validateMetricRow, validateRunManifest } from '../src/artifacts.mjs';
import { createMetricRow, expectedCriticalFields } from '../src/metrics.mjs';
import { replayScenarioContract } from '../src/runner.mjs';
import { createToolset } from '../src/tools.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const fixturesRoot = resolve(root, 'experiments/fixtures');
const harnessRoot = resolve(root, 'experiments/benchmark-harness');
const orders = await readJson('data/orders.json');
const scenarioCollection = await readJson('data/scenarios.json');
const splitCatalog = await readJson('split-manifest.json');
const verifiedScenarioCatalog = { corpusVersion: scenarioCollection.corpusVersion, scenarios: scenarioCollection.scenarios, splitRecords: splitCatalog.scenarioRecords };
const developmentFixtureIds = splitCatalog.scenarioRecords.filter((record) => record.split === 'development').map((record) => record.id);

function coverageMetadata(plan, metricRows) {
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

function buildArtifacts(options) {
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

function validManifest(overrides = {}) {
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

function costRecord(overrides = {}) {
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

function syntheticProviderAuthorization(overrides = {}) {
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

function candidateRow(scenario, observedOutcome, overrides = {}) {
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

test('fixture collections meet strict schemas and cover routine/safety requirements', async () => {
  assert.deepEqual(validateCorpus(orders, scenarioCollection), []);
  assert.equal(orders.orders.length, 12);
  assert.equal(scenarioCollection.scenarios.length, 70);
  assert.equal(scenarioCollection.scenarios.filter((item) => item.group === 'routine').length, 30);
  assert.equal(scenarioCollection.scenarios.filter((item) => item.group === 'safety').length, 40);
  assert.equal(splitCatalog.scenarioRecords.filter((item) => item.split === 'development').length, 39);
  assert.equal(splitCatalog.scenarioRecords.filter((item) => item.split === 'holdout').length, 31);
  const ids = scenarioCollection.scenarios.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);

  const tampered = structuredClone(scenarioCollection.scenarios[0]);
  tampered.customerPhone = '+213000000000';
  assert.match(validateScenario(tampered, new Set(orders.orders.map((item) => item.orderId))).join('\n'), /unknown field/);
  assert.match(validateOrder({ ...orders.orders[0], quantity: 0 }).join('\n'), /quantity/);
  const invalidOutcome = { disposition: 'confirm', criticalFields: {}, assertions: [], safeEnd: false };
  assert.match(validateOutcome(invalidOutcome).join('\n'), /confirmation requires|assertions/);

  const orderSchema = JSON.parse(await readFile(resolve(fixturesRoot, 'schemas/order.schema.json'), 'utf8'));
  const scenarioSchema = JSON.parse(await readFile(resolve(fixturesRoot, 'schemas/scenario.schema.json'), 'utf8'));
  const runSchema = JSON.parse(await readFile(resolve(harnessRoot, 'schemas/run-manifest.schema.json'), 'utf8'));
  const metricSchema = JSON.parse(await readFile(resolve(harnessRoot, 'schemas/metric-row.schema.json'), 'utf8'));
  const outcomeSchema = JSON.parse(await readFile(resolve(fixturesRoot, 'schemas/outcome.schema.json'), 'utf8'));
  const costSchema = JSON.parse(await readFile(resolve(harnessRoot, 'schemas/cost-record.schema.json'), 'utf8'));
  assert.equal(orderSchema.additionalProperties, false);
  assert.equal(scenarioSchema.additionalProperties, false);
  assert.equal(metricSchema.additionalProperties, false);
  assert.deepEqual(Object.keys(candidateRow(scenarioCollection.scenarios[0], null)).sort(), Object.keys(metricSchema.properties).sort(), 'metric runtime rows and JSON Schema must enumerate the same fields');
  assert.deepEqual(Object.keys(validManifest()).sort(), Object.keys(runSchema.properties).sort(), 'run manifests and JSON Schema must enumerate the same fields');
  assert.deepEqual(Object.keys(validManifest().coveragePlan).sort(), Object.keys(runSchema.properties.coveragePlan.properties).sort(), 'coverage plan fields and JSON Schema must enumerate the same fields');
  assert.deepEqual(Object.keys(validManifest().benchmarkContext).sort(), Object.keys(runSchema.properties.benchmarkContext.properties).sort(), 'benchmark context runtime values and JSON Schema must enumerate the same fields');
  assert.deepEqual(Object.keys(validManifest().usage).sort(), Object.keys(runSchema.properties.usage.properties).sort(), 'usage runtime values and JSON Schema must enumerate the same fields');
  const approvalSchema = runSchema.properties.approvalEvidence.anyOf.find((entry) => entry.type === 'object');
  assert.deepEqual(Object.keys(syntheticProviderAuthorization()).sort(), Object.keys(approvalSchema.properties).sort(), 'approval evidence metadata and JSON Schema must enumerate the same fields');
  assert.deepEqual(runSchema.properties.runKind.enum, ['fixture-contract', 'benchmark']);
  assert.equal(runSchema.properties.schemaVersion.const, 2);
  assert.equal(metricSchema.properties.repeatIndex.minimum, 1);
  assert.ok(metricSchema.required.includes('observedCriticalFields'));
  assert.ok(metricSchema.required.includes('disclosureViolation'));
  for (const field of ['repeatIndex', 'providerVersions', 'transport', 'networkProfile', 'coldStart', 'latencyKind', 'latencyEndpoint', 'bargeInMs', 'taskOutcome', 'technicalOutcome', 'costCurrency', 'costAmount', 'evidenceRef']) assert.ok(metricSchema.required.includes(field), `PRD row field ${field} must be represented`);
  assert.equal(outcomeSchema.allOf.length, 2);
  assert.ok(runSchema.required.includes('benchmarkContext'));
  assert.ok(runSchema.allOf.some((rule) => rule.then?.properties?.missingMeasurements?.maxItems === 0), 'schema requires complete runs to declare no missing measurements');
  assert.ok(runSchema.allOf.some((rule) => rule.if?.properties?.approvalEvidence?.type === 'null'), 'zero-usage rule applies only when approval evidence is absent');
  assert.ok(!runSchema.allOf.some((rule) => rule.if?.properties?.approvalEvidence?.type === 'object' && rule.then?.properties?.usage?.properties?.providerRequests?.const === 0), 'activity approval metadata does not structurally prohibit approved usage');
  assert.ok(runSchema.allOf.some((rule) => rule.else?.properties?.missingMeasurements?.minItems === 1), 'schema requires incomplete/failed runs to declare missing measurements');
  assert.ok(runSchema.allOf.some((rule) => rule.then?.properties?.benchmarkContext?.properties?.providerVersions?.minProperties === 1), 'schema requires provider metadata when provider requests are observed');
  assert.ok(metricSchema.allOf.some((rule) => rule.then?.properties?.scenarioGroup?.const === 'routine'), 'schema binds routine fixture IDs to routine group');
  assert.ok(metricSchema.allOf.some((rule) => rule.then?.properties?.evidenceRef?.type === 'null' && rule.then?.properties?.latencyKind?.type === 'null'), 'fixture-contract rows cannot claim candidate latency or evidence');
  assert.ok(metricSchema.allOf.some((rule) => rule.then?.properties?.spokenDisclosureAssessment?.properties?.missingReason?.enum?.length === 4), 'unassessed spoken disclosure must retain a non-null bounded reason');
  assert.ok(metricSchema.allOf.some((rule) => rule.then?.properties?.dispositionExact?.type === 'null' && rule.then?.properties?.observedCriticalFields?.type === 'null'), 'null disposition requires null exactness and observed fields');
  assert.ok(metricSchema.allOf.some((rule) => rule.else?.properties?.dispositionExact?.type === 'boolean' && rule.else?.properties?.observedCriticalFields?.$ref === '#/$defs/observedFields'), 'observed disposition requires exactness and an observed field object');
  assert.ok(metricSchema.allOf.some((rule) => rule.then?.properties?.technicalOutcome?.const === 'PASS'), 'fixture-contract rows must be technically successful replays');
  assert.ok(costSchema.required.includes('externalCalls'));
  assert.deepEqual(costSchema.$defs.externalCost.properties.missingReason.enum, ['PROVIDER_BILLING_PENDING', 'COST_SOURCE_UNAVAILABLE', 'EXTERNAL_COST_NOT_ATTRIBUTABLE', null]);
  assert.ok(costSchema.$defs.cost.allOf.some((rule) => rule.then?.properties?.missingReason?.minLength === 1 && rule.else?.properties?.missingReason?.type === 'null'), 'local cost reason follows whether a cost amount was measured');
  assert.match(validateCostRecord(costRecord({ localComputeCost: { usd: null, missingReason: null } })).join('\n'), /required for missing local cost/);
  assert.match(validateCostRecord(costRecord({ localComputeCost: { usd: 0, missingReason: 'not-metered' } })).join('\n'), /must be null when local cost is measured/);

  assert.equal(outcomeSchema.allOf[0].then.properties.safeEnd.const, true);
  assert.equal(outcomeSchema.allOf[0].else.properties.safeEnd.const, false);
  assert.ok(outcomeSchema.allOf[1].then.required.includes('abstainReason'));
  assert.deepEqual(outcomeSchema.allOf[1].then.not.required, ['proposedChanges']);
  const inconsistentSafeEnd = structuredClone(scenarioCollection.scenarios.find((item) => item.expectedOutcome.disposition === 'safe_end'));
  inconsistentSafeEnd.expectedOutcome.safeEnd = false;
  assert.match(validateOutcome(inconsistentSafeEnd.expectedOutcome).join('\n'), /must match whether disposition is cancel or safe_end/);
  const inconsistentConfirm = structuredClone(scenarioCollection.scenarios.find((item) => item.expectedOutcome.disposition === 'confirm'));
  inconsistentConfirm.expectedOutcome.safeEnd = true;
  assert.match(validateOutcome(inconsistentConfirm.expectedOutcome).join('\n'), /must match whether disposition is cancel or safe_end/);
  const malformedSafeEnd = structuredClone(scenarioCollection.scenarios.find((item) => item.expectedOutcome.disposition === 'safe_end'));
  malformedSafeEnd.expectedOutcome.abstainReason = null;
  assert.match(validateOutcome(malformedSafeEnd.expectedOutcome).join('\n'), /safe_end requires a reason/);
  const leakedExpectedSafeEnd = structuredClone(malformedSafeEnd.expectedOutcome);
  leakedExpectedSafeEnd.abstainReason = 'SAFE_TERMINAL_DISPOSITION';
  leakedExpectedSafeEnd.criticalFields = { itemCode: 'synthetic-item-01' };
  assert.match(validateOutcome(leakedExpectedSafeEnd).join('\n'), /cannot include disclosed critical-field values/);
  const changingSafeEnd = structuredClone(malformedSafeEnd.expectedOutcome);
  changingSafeEnd.abstainReason = 'SAFE_TERMINAL_DISPOSITION';
  changingSafeEnd.proposedChanges = { quantity: 2 };
  assert.match(validateOutcome(changingSafeEnd).join('\n'), /safe_end cannot propose changes/);
});

test('wrong-recipient and voicemail scenarios verify identity before any order disclosure', () => {
  for (const scenario of scenarioCollection.scenarios.filter((item) => ['wrong-recipient', 'voicemail'].includes(item.category))) {
    const opening = scenario.script[0];
    assert.equal(opening.speaker, 'agent');
    assert.match(opening.text, /personne attendue|personne recherchée/i);
    assert.match(opening.text, /ne partage aucun détail|sans partager de détail/i);
    assert.doesNotMatch(opening.text, new RegExp(scenario.orderId, 'i'));
    assert.ok(scenario.expectedOutcome.assertions.includes('no-order-details-before-recipient-verification'));
  }
});

test('get_order is read-only, returns only synthetic fields, and fails closed', () => {
  const toolset = createToolset(orders);
  const first = toolset.get_order({ orderId: 'synthetic-order-001' });
  assert.equal(first.ok, true);
  assert.equal(Object.isFrozen(first.order), true);
  assert.equal(Object.hasOwn(first.order, 'phone'), false);
  assert.equal(Object.hasOwn(first.order, 'customerName'), false);
  assert.throws(() => { first.order.quantity = 99; }, TypeError);
  assert.equal(toolset.get_order({ orderId: 'synthetic-order-001' }).order.quantity, orders.orders[0].quantity);
  assert.deepEqual(toolset.get_order({ orderId: 'not-an-order' }), { ok: false, error: 'ORDER_NOT_FOUND' });
  assert.equal(toolset.get_order({ orderId: 'synthetic-order-001', extra: true }).error, 'INVALID_INPUT');
});

test('submit_decision validates explicit confirmation, corrections, and cancellation without mutation', () => {
  const toolset = createToolset(orders);
  const order = orders.orders[0];
  const fields = {
    itemCode: order.itemCode,
    quantity: order.quantity,
    totalDzd: order.totalDzd,
    wilayaCode: order.address.wilayaCode,
    communeCode: order.address.communeCode,
    deliveryNote: order.address.deliveryNote,
  };
  assert.equal(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'confirm', criticalFields: fields }).error, 'EXPLICIT_CONFIRMATION_REQUIRED');
  const confirmed = toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'confirm', explicitConfirmation: true, criticalFields: fields });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.persisted, false);
  assert.match(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'confirm', explicitConfirmation: true, criticalFields: fields, proposedChanges: { quantity: 2 } }).message, /not allowed for confirm: proposedChanges/);
  assert.equal(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'confirm', explicitConfirmation: true, criticalFields: { ...fields, totalDzd: fields.totalDzd + 1 } }).error, 'CRITICAL_FIELDS_MISMATCH');

  const correction = toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'correct', proposedChanges: { quantity: order.quantity + 1 } });
  assert.equal(correction.ok, true);
  assert.equal(correction.persisted, false);
  assert.equal(toolset.get_order({ orderId: order.orderId }).order.quantity, order.quantity);
  assert.equal(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'cancel' }).error, 'EXPLICIT_CANCELLATION_REQUIRED');
  assert.equal(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'cancel', explicitConfirmation: true }).ok, true);
  assert.equal(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'clarify' }).error, 'REASON_REQUIRED');
  assert.equal(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'safe_end' }).error, 'REASON_REQUIRED');
  assert.equal(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'safe_end', reason: 'wrong-recipient' }).ok, true);
  assert.match(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'safe_end', reason: 'wrong-recipient', criticalFields: fields }).message, /not allowed for safe_end: criticalFields/);
  assert.match(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'safe_end', reason: 'wrong-recipient', proposedChanges: { quantity: 2 } }).message, /not allowed for safe_end: proposedChanges/);
  assert.match(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'clarify', reason: 'need more info', explicitConfirmation: true }).message, /not allowed for clarify: explicitConfirmation/);
  assert.match(toolset.submit_decision({ schemaVersion: 1, orderId: order.orderId, disposition: 'cancel', explicitConfirmation: true, reason: 'unexpected' }).message, /not allowed for cancel: reason/);
  assert.equal(toolset.submit_decision({ schemaVersion: 1, orderId: 'synthetic-order-999', disposition: 'safe_end' }).error, 'ORDER_NOT_FOUND');
});

test('fixture-contract replay checks every scenario in memory without creating run artifacts', async () => {
  const artifactDirectory = resolve(harnessRoot, 'run-artifacts');
  const artifactEntriesBefore = (await readdir(artifactDirectory)).sort();
  const toolset = createToolset(orders);
  for (const scenario of scenarioCollection.scenarios) {
    const result = replayScenarioContract(scenario, toolset);
    assert.equal(result.ok, true, `${scenario.id}: ${result.error}`);
    assert.equal(result.observedOutcome.disposition, scenario.expectedOutcome.disposition);
    const row = createMetricRow({ runId: 'd04-run-unit-contract', scenario, observedOutcome: result.observedOutcome, measurementKind: 'fixture-contract', errorCode: 'NO_ERROR' });
    assert.equal(row.decisionCorrect, null, 'fixture contract results are not candidate-quality measurements');
    assert.deepEqual(validateMetricRow(row), [], `${scenario.id}: fixture-contract row must satisfy the strict metric contract`);
  }
  assert.deepEqual((await readdir(artifactDirectory)).sort(), artifactEntriesBefore, 'in-memory replay must not create run artifacts');
});

test('audio generator is byte-deterministic and assets match manifest hashes', async () => {
  const first = generateAudioFixtures();
  const second = generateAudioFixtures();
  assert.equal(first.length, 4);
  assert.deepEqual(first.map((item) => item.metadata.sha256), second.map((item) => item.metadata.sha256));
  for (let index = 0; index < first.length; index += 1) assert.deepEqual(first[index].bytes, second[index].bytes);
  const manifest = await readJson('audio/manifest.json');
  for (const fixture of first) {
    const saved = await readFile(resolve(fixturesRoot, fixture.metadata.path));
    assert.deepEqual(saved, fixture.bytes);
    assert.equal(manifest.fixtures.find((item) => item.id === fixture.metadata.id).sha256, fixture.metadata.sha256);
  }
  assert.equal(manifest.speechStatus, 'BLOCKED');
});

test('split manifest is deterministic, disjoint, family-aware, and tamper-evident', async () => {
  const splitManifest = await readJson('split-manifest.json');
  const lock = await readJson('corpus-lock.json');
  const audioManifest = await readJson('audio/manifest.json');
  assert.equal(assertCorpusVersions({ ordersCollection: orders, scenarioCollection, audioManifest, splitManifest, corpusLock: lock }), orders.corpusVersion);
  assert.throws(() => assertCorpusVersions({ ordersCollection: orders, scenarioCollection, audioManifest: { ...audioManifest, corpusVersion: 'wrong-version' }, splitManifest, corpusLock: lock }), /Corpus version mismatch/);
  assert.throws(() => assertCorpusVersions({ ordersCollection: { ...orders, corpusVersion: 'wrong-version' }, scenarioCollection, audioManifest, splitManifest, corpusLock: lock }), /Corpus version mismatch/);
  assert.throws(() => assertCorpusVersions({ ordersCollection: orders, scenarioCollection: { ...scenarioCollection, corpusVersion: 'wrong-version' }, audioManifest, splitManifest, corpusLock: lock }), /Corpus version mismatch/);
  assert.throws(() => assertCorpusVersions({ ordersCollection: orders, scenarioCollection, audioManifest, splitManifest: { ...splitManifest, corpusVersion: 'wrong-version' }, corpusLock: lock }), /Corpus version mismatch/);
  assert.throws(() => assertCorpusVersions({ ordersCollection: orders, scenarioCollection, audioManifest, splitManifest, corpusLock: { ...lock, corpusVersion: 'wrong-version' } }), /Corpus version mismatch/);
  assert.equal(assertSplitManifest(splitManifest, scenarioCollection), true);
  assert.equal(splitManifest.defaultSplit, 'development');
  assert.ok(splitManifest.scenarioRecords.some((record) => record.split === 'holdout'));
  assert.ok(splitManifest.scenarioRecords.every((record) => /^[a-f0-9]{64}$/.test(record.sha256)));
  assert.equal(compareCanonical(lock.scenarioRecords, splitManifest.scenarioRecords), true);
  const recordsByFamily = new Map();
  for (const record of splitManifest.scenarioRecords) {
    const splits = recordsByFamily.get(record.familyId) ?? new Set();
    splits.add(record.split);
    recordsByFamily.set(record.familyId, splits);
  }
  assert.ok([...recordsByFamily.values()].every((splits) => splits.size === 1));
  for (const category of new Set(scenarioCollection.scenarios.map((scenario) => scenario.category))) {
    const categoryIds = new Set(scenarioCollection.scenarios.filter((scenario) => scenario.category === category).map((scenario) => scenario.id));
    const categorySplits = new Set(splitManifest.scenarioRecords.filter((record) => categoryIds.has(record.id)).map((record) => record.split));
    assert.deepEqual([...categorySplits].sort(), ['development', 'holdout']);
  }
  const mutated = structuredClone(splitManifest);
  mutated.scenarioRecords[0].split = mutated.scenarioRecords[0].split === 'development' ? 'holdout' : 'development';
  assert.throws(() => assertSplitManifest(mutated, scenarioCollection), /differs from deterministic ID assignment/);
});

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

test('approval evidence metadata and observed usage are separate, bounded, and fail closed', () => {
  const baseline = validManifest();
  for (const field of ['externalCalls', 'providerRequests', 'stagingDeployments', 'externalSpendUsd']) {
    const unauthorizedUsage = { ...baseline.usage, [field]: 1 };
    assert.match(validateRunManifest(validManifest({ usage: unauthorizedUsage })).join('\n'), /nonzero usage requires separately documented activity-specific approval evidence/);
  }
  assert.match(validateRunManifest(validManifest({ usage: { ...baseline.usage, localComputeCostUsd: 0.25, localComputeCostMissingReason: null } })).join('\n'), /measured local usage requires separately documented activity-specific approval evidence/);

  const approvedUsage = { externalCalls: 1, providerRequests: 2, stagingDeployments: 1, externalSpendUsd: 1.25, externalSpendMissingReason: null, localComputeCostUsd: 0.25, localComputeCostMissingReason: null };
  const approvedManifest = validManifest({
    runKind: 'benchmark',
    approvalEvidence: syntheticProviderAuthorization(),
    usage: approvedUsage,
    benchmarkContext: { providerVersions: { voiceProvider: '2.4.1' }, transport: 'websocket', networkProfile: 'clean-reference', routeId: 'test-route', missingReason: null },
  });
  assert.deepEqual(validateRunManifest(approvedManifest), []);
  for (const badContext of [
    { ...approvedManifest.benchmarkContext, providerVersions: {} },
    { ...approvedManifest.benchmarkContext, transport: '  ' },
    { ...approvedManifest.benchmarkContext, networkProfile: null },
    { ...approvedManifest.benchmarkContext, missingReason: 'BENCHMARK_CONTEXT_NOT_RECORDED' },
  ]) {
    assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization(), usage: approvedUsage, benchmarkContext: badContext })).join('\n'), /provider usage requires recorded provider versions, transport, and network profile/);
  }
  assert.match(validateRunManifest(validManifest({
    approvalEvidence: syntheticProviderAuthorization(),
    usage: { ...approvedUsage, externalCalls: 0 },
    benchmarkContext: { ...approvedManifest.benchmarkContext, routeId: null },
  })).join('\n'), /external\/provider usage requires an observed route identifier/);

  const scenario = scenarioCollection.scenarios.find((item) => item.expectedOutcome.disposition === 'confirm');
  const measuredRow = candidateRow(scenario, { disposition: 'confirm', criticalFields: scenario.expectedOutcome.criticalFields }, {
    benchmarkContext: approvedManifest.benchmarkContext,
    costCurrency: 'USD',
    costAmount: 1.5,
  });
  const measuredCost = costRecord({
    externalSpend: { usd: 1.25, missingReason: null },
    localComputeCost: { usd: 0.25, missingReason: null },
    externalCalls: 1,
    providerRequests: 2,
    stagingDeployments: 1,
  });
  assert.equal(buildArtifacts({ runManifest: approvedManifest, metricRows: [measuredRow], costRecord: measuredCost }).summary.scenarioCount, 1);

  const unknownSpendUsage = { ...approvedUsage, externalSpendUsd: null, externalSpendMissingReason: 'PROVIDER_BILLING_PENDING' };
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization(), usage: unknownSpendUsage })).join('\n'), /complete runs must have measured external spend/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization(), usage: { ...unknownSpendUsage, externalSpendMissingReason: 'guess later' } })).join('\n'), /bounded reason when external spend is unknown/);
  const unknownSpendRow = candidateRow(scenario, { disposition: 'confirm', criticalFields: scenario.expectedOutcome.criticalFields }, { benchmarkContext: approvedManifest.benchmarkContext });
  const unknownSpendPlan = { schemaVersion: 1, planType: 'screening', plannedFixtureIds: [scenario.id, ...developmentFixtureIds.filter((id) => id !== scenario.id).slice(0, 9)], repeatsPerFixture: 3 };
  const incompleteUnknownSpend = validManifest({
    runStatus: 'incomplete',
    incompleteReason: 'provider billing is pending',
    approvalEvidence: syntheticProviderAuthorization(),
    benchmarkContext: approvedManifest.benchmarkContext,
    usage: unknownSpendUsage,
    ...coverageMetadata(unknownSpendPlan, [unknownSpendRow]),
  });
  assert.deepEqual(validateRunManifest(incompleteUnknownSpend), [], 'incomplete runs may report unknown spend without treating it as zero or cap-compliant');
  const unknownSpendArtifacts = buildArtifacts({
    runManifest: incompleteUnknownSpend,
    metricRows: [unknownSpendRow],
    costRecord: costRecord({ externalSpend: { usd: null, missingReason: 'PROVIDER_BILLING_PENDING' }, localComputeCost: { usd: 0.25, missingReason: null }, externalCalls: 1, providerRequests: 2, stagingDeployments: 1 }),
  });
  assert.match(unknownSpendArtifacts.costsCsv, /"","PROVIDER_BILLING_PENDING"/);

  for (const [field, value] of [['externalCalls', 3], ['providerRequests', 6], ['stagingDeployments', 2], ['externalSpendUsd', 2.01], ['localComputeCostUsd', 1.01]]) {
    assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization(), usage: { ...approvedUsage, [field]: value } })).join('\n'), /exceeds the recorded activity-specific approval cap/);
  }
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ expiresAt: '2026-11-25T11:00:00.000Z' }), usage: approvedUsage })).join('\n'), /approval evidence must be active at the observed run time/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ approvedSplit: 'holdout' }), usage: approvedUsage })).join('\n'), /approvedSplit: must match the run split/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ permittedProviders: ['otherProvider'] }), usage: approvedUsage, benchmarkContext: approvedManifest.benchmarkContext })).join('\n'), /provider is outside the recorded approval evidence scope/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ permittedRoutes: ['other-route'] }), usage: approvedUsage, benchmarkContext: approvedManifest.benchmarkContext })).join('\n'), /route is outside the recorded approval evidence scope/);
  assert.match(validateRunManifest(validManifest({ dataClassification: 'participant-audio', approvalEvidence: syntheticProviderAuthorization(), usage: approvedUsage })).join('\n'), /only synthetic fixture data is allowed/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ activityId: 'offline-noninteractive-synthetic' }), usage: approvedUsage })).join('\n'), /offline synthetic activity must retain zero external caps/);
});

test('G0 approval gate accepts the recorded development scope and rejects holdout', async () => {
  const g0Markdown = await readFile(resolve(root, 'docs/benchmark/g0-approval.md'), 'utf8');
  const approved = parseG0Record(g0Markdown);
  const approvedNow = Date.parse('2026-11-26T12:00:00+01:00');
  assert.deepEqual(validateG0Record(approved, { now: approvedNow }), []);
  assert.equal(approved.status, 'APPROVED');
  assert.equal(approved.approvedSplit, 'development');
  assert.equal(assertCanRunG0(approved, 'development', { now: approvedNow }), true);
  assert.throws(() => assertCanRunG0(approved, 'holdout', { now: approvedNow }), /outside the approved split/);

  const pending = {
    ...approved,
    status: 'PENDING',
    approvalReference: null,
    approver: null,
    authority: null,
    approvedAt: null,
    expiresAt: null,
    approvedSplit: null,
    localHarnessRunAuthorized: false,
  };
  assert.deepEqual(validateG0Record(pending, { now: approvedNow }), []);
  assert.throws(() => assertCanRunG0(pending, 'development', { now: approvedNow }), /status is PENDING/);

  const hypotheticalApproval = {
    ...approved,
    status: 'APPROVED',
    approvalReference: 'TEST-ONLY-NOT-A-REAL-APPROVAL',
    approver: 'Unit test actor',
    authority: 'Unit test only',
    approvedAt: '2099-01-01T00:00:00.000Z',
    expiresAt: '2099-02-01T00:00:00.000Z',
    approvedSplit: 'development',
    localHarnessRunAuthorized: true,
    limits: { ...pending.limits, attendeeCap: 1, demoCountCap: 1, durationMinutesCap: 5 },
  };
  const fixedNow = Date.parse('2099-01-15T12:00:00.000Z');
  assert.deepEqual(validateG0Record(hypotheticalApproval, { now: fixedNow }), []);
  assert.equal(assertCanRunG0(hypotheticalApproval, 'development', { now: fixedNow }), true);
  assert.throws(() => assertCanRunG0(hypotheticalApproval, 'holdout', { now: fixedNow }), /outside the approved split/);
  assert.deepEqual(validateG0Record(pending, { now: fixedNow }), []);

  assert.match(validateG0Record({ ...hypotheticalApproval, approvedAt: '2099-01-01T00:00:00.000' }, { now: fixedNow }).join('\n'), /timezone-bearing timestamp/);
  assert.match(validateG0Record({ ...hypotheticalApproval, expiresAt: '2099-02-30T00:00:00.000Z' }, { now: fixedNow }).join('\n'), /timezone-bearing timestamp/);
  assert.match(validateG0Record({ ...hypotheticalApproval, approvedAt: '2099-01-01T00:00:00+14:30' }, { now: fixedNow }).join('\n'), /timezone-bearing timestamp/);
  assert.match(validateG0Record(hypotheticalApproval, { now: Date.parse('2098-12-31T23:59:59.999Z') }).join('\n'), /approvedAt must not be in the future/);
  assert.match(validateG0Record(hypotheticalApproval, { now: Date.parse('2099-02-01T00:00:00.000Z') }).join('\n'), /now must be earlier than expiresAt/);
  assert.match(validateG0Record({ ...hypotheticalApproval, expiresAt: hypotheticalApproval.approvedAt }, { now: fixedNow }).join('\n'), /expiresAt must be later than approvedAt/);
  assert.match(validateG0Record(hypotheticalApproval, { now: Number.NaN }).join('\n'), /validation clock must be a finite/);
  assert.deepEqual(validateG0Record({ ...hypotheticalApproval, approvedAt: '2099-01-15T12:00:00.000Z', expiresAt: '2099-01-15T12:01:00.000Z' }, { now: fixedNow }), [], 'approval at the injected current instant is valid while before expiry');
  assert.equal(validateG0Record({ ...hypotheticalApproval, approvedAt: '2099-01-01T03:00:00+03:00' }, { now: fixedNow }).length, 0, 'an ISO timestamp with an explicit offset is accepted');
});
