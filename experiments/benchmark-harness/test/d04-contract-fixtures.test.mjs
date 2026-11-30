import { test } from 'node:test';
import { fixturesRoot, harnessRoot, orders, scenarioCollection, splitCatalog, validManifest, costRecord, syntheticProviderAuthorization, candidateRow, assert, readFile, resolve, generateAudioFixtures, assertCorpusVersions, assertSplitManifest, compareCanonical, readJson, validateCorpus, validateOrder, validateOutcome, validateScenario, validateCostRecord } from './d04-contract-support.mjs';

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
