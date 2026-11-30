import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApiProxyHeaders } from '../e2e/proxy-headers.mjs';

test('local API proxy changes upstream Host while preserving the strict browser Origin', () => {
  const headers = createApiProxyHeaders({
    origin: 'https://localhost:3001',
    host: 'localhost:3001',
    'content-type': 'application/json',
  });

  assert.equal(headers.origin, 'https://localhost:3001');
  assert.equal(headers.host, '127.0.0.1:8787');
  assert.equal(headers['cf-connecting-ip'], '127.0.0.1');
});
