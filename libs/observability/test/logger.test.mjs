import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogger } from '../src/logger.ts';

test('structured logger emits timestamped events and removes sensitive fields', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  logger.info('api_request_failed', { organizationId: 'org_1', count: 1, accessToken: 'secret' });
  assert.equal(records.length, 1);
  assert.equal(records[0].event, 'api_request_failed');
  assert.equal(records[0].fields.organizationId, 'org_1');
  assert.equal('accessToken' in records[0].fields, false);
  assert.equal(Number.isNaN(Date.parse(records[0].timestamp)), false);
});

test('structured logger removes sensitive fields at every depth and from error objects', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  const error = new Error('visitor phone +213 555 123 456 said: confirm my order');
  error.phoneNumber = '+213 555 123 456';
  logger.error('workflow_queue_message_failed', {
    code: 'UPSTREAM_FAILURE',
    phoneNumber: '+213 555 123 456',
    request: {
      prompt: 'Place the order for +213 555 123 456',
      nested: { transcript: 'My address is 12 Main Street', safe: 'raw text is not metadata' },
    },
    responseBody: 'transcript and provider payload',
    exception: error,
    metadata: { reason: 'timeout', count: 2, tokenValue: 'secret-value' },
  });

  const serialized = JSON.stringify(records[0]);
  assert.equal(serialized.includes('+213 555 123 456'), false);
  assert.equal(serialized.includes('Place the order'), false);
  assert.equal(serialized.includes('transcript and provider payload'), false);
  assert.equal(serialized.includes('raw text is not metadata'), false);
  assert.equal(serialized.includes('secret-value'), false);
  assert.equal(serialized.includes('confirm my order'), false);
  assert.deepEqual(records[0].fields.exception, { errorName: 'Error' });
  assert.deepEqual(records[0].fields.metadata, { count: 2 });
});

test('structured logger redacts phone numbers, email addresses, and common credential formats in safe metadata fields', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  logger.warn('api_request_failed', {
    reason: 'recipient +213 555 123 456, user@example.test, Bearer abc123456789, sk-proj_abcdefghijklmnop',
  });

  const serialized = JSON.stringify(records[0]);
  assert.equal(serialized.includes('+213 555 123 456'), false);
  assert.equal(serialized.includes('user@example.test'), false);
  assert.equal(serialized.includes('Bearer abc123456789'), false);
  assert.equal(serialized.includes('sk-proj_abcdefghijklmnop'), false);
});

test('structured logger bounds recursion and handles cyclic objects', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  const cyclic = {};
  cyclic.metadata = cyclic;
  logger.info('api_request_failed', { metadata: cyclic });

  assert.doesNotThrow(() => JSON.stringify(records[0]));
  assert.equal(JSON.stringify(records[0]).includes('metadata'), true);
  assert.equal(JSON.stringify(records[0]).includes('[REDACTED]'), true);
});

test('structured logger does not invoke getters while sanitizing fields', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  const unsafe = Object.defineProperty({}, 'content', { enumerable: true, get: () => { throw new Error('getter invoked'); } });

  assert.doesNotThrow(() => logger.info('api_request_failed', { detail: unsafe }));
  assert.equal(JSON.stringify(records[0]).includes('getter invoked'), false);
});

test('structured logger drops unregistered events and personal names in metadata', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  logger.error('Amine Amine', { reason: 'Yagoub', name: 'Amine', errorName: 'Yagoub' });
  logger.error('api_request_failed', {
    reason: 'Yagoub',
    name: 'Amine',
    errorName: 'Amina',
    code: 'personal-name',
  });

  assert.equal(records.length, 1);
  assert.equal(records[0].event, 'api_request_failed');
  assert.deepEqual(records[0].fields, {});
  assert.equal(JSON.stringify(records).includes('Amine'), false);
  assert.equal(JSON.stringify(records).includes('Yagoub'), false);
});

test('structured logger preserves registered event codes and enumerated metadata', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  logger.warn('workflow_outbox_publish_unavailable', { reason: 'queue_binding_missing' });
  logger.warn('mobile.startup_analytics_rejected', { eventName: 'app_first_opened', code: 'queue_full' });

  assert.equal(records.length, 2);
  assert.equal(records[0].fields.reason, 'queue_binding_missing');
  assert.equal(records[1].fields.eventName, 'app_first_opened');
  assert.equal(records[1].fields.code, 'queue_full');
});

test('structured logger does not retain dynamic object keys', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  logger.error('workflow_queue_message_failed', {
    metadata: { Yagoub: 'private', reason: 'queue_binding_missing', count: 3 },
  });

  assert.deepEqual(records[0].fields.metadata, { reason: 'queue_binding_missing', count: 3 });
  assert.equal(JSON.stringify(records).includes('Yagoub'), false);
});

test('structured logger rejects numeric phone values and retains only bounded numeric metadata', () => {
  const records = [];
  const logger = createLogger((record) => records.push(record));
  logger.warn('workflow_outbox_reconciliation_incomplete', {
    organizationId: 2135551234,
    count: 2135551234,
    apiStatus: 2135551234,
    published: 3,
    deferred: 1,
    exhausted: 0,
    metadata: { organizationId: 2135551234, count: 2135551234, apiStatus: 200, published: 4 },
  });

  assert.deepEqual(records[0].fields, {
    published: 3,
    deferred: 1,
    exhausted: 0,
    metadata: { apiStatus: 200, published: 4 },
  });
  assert.equal(JSON.stringify(records).includes('2135551234'), false);
});
