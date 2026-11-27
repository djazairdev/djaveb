import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addMoney, createId, createMoney, CurrencyCodeSchema, IdentifierSchema, MarketCodeSchema, MoneySchema, PaginationSchema, parseMoneyInput } from '../src/validation.ts';

test('Money stores safe integer minor units and rejects invalid values', () => {
  assert.deepEqual(createMoney(1234, 'DZD'), { amount_minor: 1234, currency: 'DZD' });
  assert.equal(MoneySchema.safeParse({ amount_minor: 1.5, currency: 'DZD' }).success, false);
  assert.equal(MoneySchema.safeParse({ amount_minor: Number.MAX_SAFE_INTEGER + 1, currency: 'DZD' }).success, false);
  assert.equal(CurrencyCodeSchema.safeParse('ZZZ').success, false);
  assert.equal(CurrencyCodeSchema.safeParse('dzd').success, false);
});

test('money arithmetic preserves integer precision and rejects mismatched currencies', () => {
  assert.deepEqual(addMoney(createMoney(99, 'DZD'), createMoney(1, 'DZD')), createMoney(100, 'DZD'));
  assert.throws(() => addMoney(createMoney(100, 'DZD'), createMoney(100, 'EUR')), /currencies must match/);
});

test('money input parsing uses exact decimal digits and rejects excess precision', () => {
  assert.deepEqual(parseMoneyInput('1234.5', 'DZD'), { amount_minor: 123450, currency: 'DZD' });
  assert.deepEqual(parseMoneyInput('0.01', 'DZD'), { amount_minor: 1, currency: 'DZD' });
  assert.deepEqual(parseMoneyInput('1', 'JPY'), { amount_minor: 1, currency: 'JPY' });
  assert.throws(() => parseMoneyInput('1.001', 'DZD'), /fractional digits/);
  assert.throws(() => parseMoneyInput('9007199254740992', 'DZD'), /safe integer/);
});

test('shared identifiers, markets, and pagination are constrained', () => {
  assert.equal(IdentifierSchema.safeParse('org_123').success, true);
  assert.equal(IdentifierSchema.safeParse('../org').success, false);
  assert.equal(MarketCodeSchema.parse('dz'), 'DZ');
  assert.equal(PaginationSchema.parse({}).limit, 25);
  assert.equal(PaginationSchema.safeParse({ limit: 101 }).success, false);
  assert.match(createId('order'), /^order_[\da-f-]{36}$/);
});
