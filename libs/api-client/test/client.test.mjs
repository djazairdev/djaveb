import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiClientError, createApiClient } from '../src/index.ts';

const response = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

test('typed client validates the synthetic order response and sends integer minor units', async () => {
  let request;
  const client = createApiClient({
    baseUrl: 'https://dashboard.example.test',
    fetcher: async (url, init) => {
      request = { url: new URL(url).pathname, init };
      return response({
        order: {
          id: 'order_00000000-0000-4000-8000-000000000001',
          reference: 'SYN-1', productName: 'Sample', quantity: 2,
          total: { amount_minor: 2500, currency: 'DZD' }, state: 'NEW', createdAt: 1,
        },
      }, 201);
    },
  });
  const created = await client.createOrder({
    reference: 'SYN-1', productName: 'Sample', quantity: 2,
    total: { amount_minor: 2500, currency: 'DZD' },
  });
  assert.equal(request.url, '/api/v1/orders');
  assert.deepEqual(JSON.parse(request.init.body), {
    reference: 'SYN-1', productName: 'Sample', quantity: 2,
    total: { amount_minor: 2500, currency: 'DZD' },
  });
  assert.equal(created.order.total.amount_minor, 2500);
});

test('typed client rejects malformed payloads and retains safe server errors', async () => {
  const invalid = createApiClient({ fetcher: async () => response({ orders: [], view: 'unknown' }) });
  await assert.rejects(invalid.listOrders());

  const denied = createApiClient({ fetcher: async () => response({ error: { code: 'FORBIDDEN', message: 'Denied.' } }, 403) });
  await assert.rejects(denied.listOrders(), (error) => {
    assert.ok(error instanceof ApiClientError);
    assert.equal(error.status, 403);
    assert.equal(error.code, 'FORBIDDEN');
    return true;
  });
});

test('health check validates the real API contract and uses the configured origin', async () => {
  let request;
  const client = createApiClient({
    baseUrl: 'https://staging.ksarjs.com',
    credentials: 'omit',
    requestTimeoutMs: 1500,
    fetcher: async (url, init) => {
      request = { url: new URL(url).href, init };
      return response({ status: 'ok' });
    },
  });

  assert.deepEqual(await client.checkHealth(), { status: 'ok' });
  assert.equal(request.url, 'https://staging.ksarjs.com/api/health');
  assert.equal(request.init.credentials, 'omit');
  assert.ok(request.init.signal instanceof AbortSignal);
});

test('health deadline aborts a request that does not resolve', async () => {
  const client = createApiClient({
    baseUrl: 'https://staging.ksarjs.com',
    requestTimeoutMs: 10,
    fetcher: async (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
    }),
  });

  await assert.rejects(client.checkHealth());
});

test('device enrollment sends the one-time pairing token only in the typed request body', async () => {
  let request;
  const client = createApiClient({
    baseUrl: 'https://staging.ksarjs.com',
    credentials: 'omit',
    fetcher: async (url, init) => {
      request = { url: new URL(url).pathname, init };
      return response({
        device: {
          id: 'device_1', displayName: 'OPPO', model: null, osBuild: null, appVersion: null,
          state: 'paired', capabilityStatus: 'unknown', pairedAt: 1, lastSeenAt: null, revokedAt: null,
        },
        deviceToken: 'd'.repeat(48),
      });
    },
  });
  await client.enrollDevice({ pairingToken: 'p'.repeat(48), displayName: 'OPPO' });
  assert.equal(request.url, '/api/v1/devices/enroll');
  assert.deepEqual(JSON.parse(request.init.body), { pairingToken: 'p'.repeat(48), displayName: 'OPPO' });
  assert.deepEqual(request.init.headers, { 'content-type': 'application/json' });
});

test('custom pairing-code issuance sends its operator code without requiring it in the response', async () => {
  let request;
  const client = createApiClient({
    baseUrl: 'https://staging.ksarjs.com',
    credentials: 'omit',
    fetcher: async (url, init) => {
      request = { url: new URL(url).pathname, init };
      return response({ expiresAt: Date.now() + 30 * 24 * 60 * 60_000, registration: 'created' });
    },
  });
  const inputCode = 'c'.repeat(51);
  await client.createDevicePairingToken({ operatorPairingCode: inputCode });
  assert.equal(request.url, '/api/v1/devices/pairing-tokens');
  assert.deepEqual(JSON.parse(request.init.body), { operatorPairingCode: inputCode });
  assert.deepEqual(request.init.headers, { 'content-type': 'application/json' });
});
