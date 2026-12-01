import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApiClient } from '../src/index.ts';

const response = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

const policy = {
  attemptLimit: 1,
  maxCallDurationSeconds: 120,
  maxConcurrentCalls: 1,
  resetMode: 'manual',
  globalSpendCap: { amount_minor: 100000, currency: 'DZD' },
  timezone: 'Africa/Algiers',
  callWindowStart: '07:00',
  callWindowEnd: '18:00',
  automaticRetries: false,
};

const quota = {
  status: 'blocked',
  attemptsUsed: 0,
  attemptsRemaining: 1,
  attemptLimit: 1,
  resetCount: 0,
  maxCallDurationSeconds: 120,
  activeCall: false,
  organizationSpendSettled: { amount_minor: 0, currency: 'DZD' },
  organizationSpendReserved: { amount_minor: 0, currency: 'DZD' },
  blockedReasons: ['CALL_ROUTE_UNAVAILABLE', 'COST_CEILING_UNAVAILABLE', 'DESTINATION_REVIEW_REQUIRED',
    'CONSENT_REVIEW_REQUIRED', 'DEVICE_CAPABILITY_UNVERIFIED'],
};

test('typed call quota client validates and sends owner quota mutations to their API routes', async () => {
  const calls = [];
  const destinationId = 'destination_test_1';
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetcher: async (url, init = {}) => {
      const path = new URL(url).pathname;
      calls.push({ path, init });
      if (path === '/api/v1/call-quota') return response({ policy, quota });
      if (path === '/api/v1/call-quota/destinations' && init.method === 'POST') {
        return response({ destination: { id: destinationId, maskedDestination: '+****0123', status: 'pending_review', createdAt: 1730000000000 } }, 201);
      }
      if (path === '/api/v1/call-quota/destinations') return response({ destinations: [] });
      if (path.endsWith(`/${destinationId}`)) return response({ removed: true });
      if (path === '/api/v1/call-quota/attempts' && init.method !== 'POST') return response({ attempts: [] });
      if (path === '/api/v1/call-quota/attempts/reconcile') return response({ result: 'reconciled', attemptId: 'attempt_test_1' });
      if (path === '/api/v1/call-quota/reset') return response({ organizationId: 'organization_test_1', resetCount: 1, attemptsRemaining: 1 });
      throw new Error(`Unexpected call quota route: ${path}`);
    },
  });

  assert.deepEqual(await client.getCallQuota(), { policy, quota });
  assert.deepEqual(await client.listCallDestinations(), { destinations: [] });
  assert.deepEqual(await client.addCallDestination({ destination: '+12025550123' }), {
    destination: { id: destinationId, maskedDestination: '+****0123', status: 'pending_review', createdAt: 1730000000000 },
  });
  assert.deepEqual(await client.removeCallDestination(destinationId), { removed: true });
  assert.deepEqual(await client.listCallAttempts(), { attempts: [] });
  assert.deepEqual(await client.reconcileCallAttempt({
    attemptId: 'attempt_test_1', disposition: 'dispatched',
    actualCost: { amount_minor: 700, currency: 'DZD' }, source: 'carrier_statement',
  }), { result: 'reconciled', attemptId: 'attempt_test_1' });
  assert.deepEqual(await client.resetCallQuota(), {
    organizationId: 'organization_test_1', resetCount: 1, attemptsRemaining: 1,
  });
  assert.deepEqual(calls.map(({ path, init }) => [path, init.method ?? 'GET']), [
    ['/api/v1/call-quota', 'GET'],
    ['/api/v1/call-quota/destinations', 'GET'],
    ['/api/v1/call-quota/destinations', 'POST'],
    [`/api/v1/call-quota/destinations/${destinationId}`, 'DELETE'],
    ['/api/v1/call-quota/attempts', 'GET'],
    ['/api/v1/call-quota/attempts/reconcile', 'POST'],
    ['/api/v1/call-quota/reset', 'POST'],
  ]);
  assert.deepEqual(JSON.parse(calls[2].init.body), { destination: '+12025550123' });
  assert.deepEqual(JSON.parse(calls[5].init.body), {
    attemptId: 'attempt_test_1', disposition: 'dispatched',
    actualCost: { amount_minor: 700, currency: 'DZD' }, source: 'carrier_statement',
  });
});

test('typed call quota client rejects invalid mutations and malformed policy responses', async () => {
  const client = createApiClient({ fetcher: async () => response({ policy: {}, quota: {} }) });
  await assert.rejects(client.getCallQuota());
  assert.throws(() => client.addCallDestination({ destination: 'not-a-phone-number' }));
  assert.throws(() => client.reconcileCallAttempt({
    attemptId: 'attempt_test_1', disposition: 'not_dispatched',
    actualCost: { amount_minor: 1, currency: 'DZD' }, source: 'confirmed_not_dispatched',
  }));
});

test('typed call quota client accepts an explicit invoice overrun reconciliation result', async () => {
  const client = createApiClient({ fetcher: async () => response({ result: 'overrun', attemptId: 'attempt_test_1' }) });
  assert.deepEqual(await client.reconcileCallAttempt({
    attemptId: 'attempt_test_1', disposition: 'dispatched',
    actualCost: { amount_minor: 100500, currency: 'DZD' }, source: 'provider_invoice',
  }), { result: 'overrun', attemptId: 'attempt_test_1' });
});
