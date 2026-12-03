import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createApiProxyHeaders } from '../e2e/proxy-headers.mjs';

test('local API proxy changes upstream Host while preserving the strict browser Origin', () => {
  const headers = createApiProxyHeaders({
    origin: 'https://localhost:3011',
    host: 'localhost:3011',
    'content-type': 'application/json',
  });

  assert.equal(headers.origin, 'https://localhost:3011');
  assert.equal(headers.host, '127.0.0.1:8788');
  assert.equal(headers['cf-connecting-ip'], '127.0.0.1');
});

test('local API proxy preserves an explicit connecting IP', () => {
  const headers = createApiProxyHeaders({
    origin: 'https://localhost:3011',
    host: 'localhost:3011',
    'cf-connecting-ip': '203.0.113.7',
  });

  assert.equal(headers.host, '127.0.0.1:8788');
  assert.equal(headers['cf-connecting-ip'], '203.0.113.7');
});

test('public e2e worker config matches the local harness origins', async () => {
  const raw = await readFile(new URL('../wrangler.e2e.jsonc', import.meta.url), 'utf8');
  const config = JSON.parse(raw);

  assert.equal(config.name, 'djaveb-public-e2e-local');
  assert.equal(config.workers_dev, false);
  assert.equal(config.vars.APP_ORIGIN, 'https://localhost:3011');
  assert.equal(config.vars.API_ORIGIN, 'http://127.0.0.1:8788');
  assert.equal(createApiProxyHeaders({}).host, new URL(config.vars.API_ORIGIN).host);
  const apiRaw = await readFile(new URL('../../api/wrangler.e2e.jsonc', import.meta.url), 'utf8');
  const apiConfig = JSON.parse(apiRaw);
  assert.equal(apiConfig.vars.APP_ORIGIN, 'https://localhost:3001');
  assert.equal(apiConfig.vars.DEMO_VERIFICATION_ORIGIN, 'https://localhost:3011');
  assert.notEqual(apiConfig.vars.CALL_JOBS_QUEUE_NAME, apiConfig.vars.DEMO_SMS_QUEUE_NAME);
});
