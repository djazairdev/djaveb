import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  OrderConfirmationInputSchema,
  OrderConfirmationSampleInput,
  OrderConfirmationWorkflowDefinition,
  OrderConfirmationWorkflowRegistry,
  publishWorkflow,
  runWorkflowAsync,
  validateWorkflowDefinition,
} from '../src/workflows/index.ts';

const limits = {
  maxNodes: 20, maxEdges: 20, maxAiCalls: 1, maxCalls: 1,
  maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 600,
};

test('W10a defines a valid canonical order workflow with fictional sample input and all safe outcomes', () => {
  assert.equal(OrderConfirmationInputSchema.safeParse(OrderConfirmationSampleInput).success, true);
  const validation = validateWorkflowDefinition(OrderConfirmationWorkflowDefinition, OrderConfirmationWorkflowRegistry, limits);
  assert.equal(validation.valid, true);
  assert.equal(OrderConfirmationWorkflowDefinition.nodes.some((node) => node.type === 'data.update_record'), false);
  assert.deepEqual(
    OrderConfirmationWorkflowDefinition.nodes.find((node) => node.id === 'route-outcome')?.config.cases,
    ['confirmed', 'cancelled', 'correction_requested', 'no_answer', 'wrong_recipient', 'opt_out', 'technical_failure', 'stopped'],
  );
  assert.equal(OrderConfirmationWorkflowDefinition.nodes.find((node) => node.id === 'route-outcome')?.config.defaultPort, 'uncertain');
});

test('W10a can create an immutable canonical snapshot without enabling voice execution', async () => {
  const published = await publishWorkflow(OrderConfirmationWorkflowDefinition, OrderConfirmationWorkflowRegistry, limits);
  assert.equal(published.ok, true);
  if (!published.ok) return;
  assert.match(published.snapshot.digest, /^sha256:v1:[0-9a-f]{64}$/);
  assert.equal(Object.isFrozen(published.snapshot.definition), true);
  const result = await runWorkflowAsync({
    runId: 'order-confirmation-test',
    definition: OrderConfirmationWorkflowDefinition,
    input: OrderConfirmationSampleInput,
  }, limits, {});
  assert.equal(result.failureCode, 'EXECUTOR_MISSING');
  assert.deepEqual(result.steps.map((step) => step.nodeType), ['trigger.manual', 'voice.call']);
});
