import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogger } from '../src/logger.ts';

test('structured logger emits timestamped events and removes sensitive fields', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  logger.info('order.created', { organizationId: 'org_1', count: 1, accessToken: 'secret' });
  assert.equal(records.length, 1);
  assert.equal(records[0].event, 'order.created');
  assert.equal(records[0].fields.organizationId, 'org_1');
  assert.equal('accessToken' in records[0].fields, false);
  assert.equal(Number.isNaN(Date.parse(records[0].timestamp)), false);
});
