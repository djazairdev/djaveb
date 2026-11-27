import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOrderRecord, validateOrderInput } from '../src/orders/rules.ts';

const validOrder = { reference: 'SYN-1', productName: 'Fabric sample', quantity: 2, total: { amount_minor: 1250, currency: 'DZD' } };

test('order rule validates and produces a synthetic new order', () => {
  assert.equal(validateOrderInput(validOrder).ok, true);
  assert.deepEqual(createOrderRecord(validOrder, 'order_1', 10), {
    ok: true,
    value: { ...validOrder, id: 'order_1', state: 'NEW', createdAt: 10 },
  });
});

test('order rule rejects invalid values and invalid persistence metadata', () => {
  assert.equal(validateOrderInput({ ...validOrder, quantity: 0 }).ok, false);
  assert.equal(validateOrderInput({ ...validOrder, extra: true }).ok, false);
  assert.equal(createOrderRecord(validOrder, '../order', 10).ok, false);
  assert.equal(createOrderRecord(validOrder, 'order_1', -1).ok, false);
  assert.equal(validateOrderInput({ ...validOrder, total: { amount_minor: -1, currency: 'DZD' } }).ok, false);
  assert.equal(validateOrderInput({ ...validOrder, total: { amount_minor: 100_000_001, currency: 'DZD' } }).ok, false);
  assert.equal(validateOrderInput({ ...validOrder, total: { amount_minor: 100, currency: 'EUR' } }).ok, false);
});
