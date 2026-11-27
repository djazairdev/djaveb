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
