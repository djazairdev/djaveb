import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApiClient } from '../src/index.ts';

const response = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

const run = {
  schemaVersion: 1,
  runId: 'run_00000000-0000-4000-8000-000000000001',
  workflowId: 'order-confirmation',
  workflowVersion: 1,
  status: 'created',
};

test('typed workflow client distinguishes default-denied create from an actual created run', async () => {
  let capturedRequest;
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetcher: async (url, init) => {
      capturedRequest = { url: new URL(url).pathname, init };
      return response({
        error: { code: 'CALL_AUTHORIZATION_DENIED', message: 'Call authorization is unavailable.' },
        authorization: { authorized: false, reasons: ['OWNER_POLICY_UNAPPROVED', 'QUOTA_UNAVAILABLE'] },
        quota: { status: 'unavailable', availableUnits: 0, reason: 'QUOTA_UNAVAILABLE' },
      }, 409);
    },
  });
  const result = await client.createWorkflowRun({
    orderReference: 'DEMO-1', item: 'Sample item', amount: { amount_minor: 100, currency: 'DZD' },
    quantity: 1, deliveryArea: 'Fictional area',
  });
  assert.equal(result.kind, 'denied');
  assert.deepEqual(result.response.authorization.reasons, ['OWNER_POLICY_UNAPPROVED', 'QUOTA_UNAVAILABLE']);
  assert.deepEqual(result.response.quota, { status: 'unavailable', availableUnits: 0, reason: 'QUOTA_UNAVAILABLE' });
  assert.equal(capturedRequest.url, '/api/v1/workflow-runs');
  assert.equal(JSON.parse(capturedRequest.init.body).workflowId, 'order-confirmation');
});

test('typed workflow client lists, reads and version-cancels only validated API payloads', async () => {
  const calls = [];
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetcher: async (url, init) => {
      calls.push({ url: new URL(url).pathname + new URL(url).search, init });
      if (init.method === 'POST') return response({ run }, 200);
      if (new URL(url).pathname.endsWith(`/${run.runId}`)) return response({ run, steps: [] });
      return response({ runs: [run] });
    },
  });
  assert.deepEqual(await client.listWorkflowRuns(20, 5), { runs: [run] });
  assert.deepEqual(await client.getWorkflowRun(run.runId), { run, steps: [] });
  assert.deepEqual(await client.cancelWorkflowRun(run.runId, 7, 'cancel_00000000-0000-4000-8000-000000000001'), { run });
  assert.equal(calls[0].url, '/api/v1/workflow-runs?limit=20&offset=5');
  assert.equal(calls[1].url, `/api/v1/workflow-runs/${run.runId}`);
  assert.equal(calls[2].url, `/api/v1/workflow-runs/${run.runId}/cancel`);
  assert.equal(calls[2].init.headers['idempotency-key'], 'cancel_00000000-0000-4000-8000-000000000001');
  assert.equal(calls[2].init.headers['if-match'], '7');
});

test('typed workflow client rejects malformed create requests and malformed denial responses', async () => {
  const invalidInputClient = createApiClient();
  await assert.rejects(invalidInputClient.createWorkflowRun({ orderReference: 'x' }));
  const malformedDenialClient = createApiClient({
    fetcher: async () => response({ authorization: { authorized: false }, quota: { availableUnits: 999 } }, 409),
  });
  await assert.rejects(malformedDenialClient.createWorkflowRun({
    orderReference: 'DEMO-2', item: 'Sample', amount: { amount_minor: 10, currency: 'DZD' },
    quantity: 1, deliveryArea: 'Fictional area',
  }));
});
