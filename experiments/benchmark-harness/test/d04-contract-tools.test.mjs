import { test } from 'node:test';
import { harnessRoot, orders, scenarioCollection, assert, readdir, resolve, validateMetricRow, createMetricRow, replayScenarioContract, createToolset } from './d04-contract-support.mjs';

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
