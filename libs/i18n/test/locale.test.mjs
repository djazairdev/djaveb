import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDateTime, formatMoney, getDirection, resolveLocale, translate } from '../src/locale.ts';

test('locale resolves user choice then market default and falls back to Arabic', () => {
  assert.equal(resolveLocale('fr-CA', 'DZ'), 'fr');
  assert.equal(resolveLocale('unknown', 'en-US'), 'en');
  assert.equal(resolveLocale('unknown', 'DZ'), 'ar');
  assert.equal(resolveLocale(undefined, undefined), 'ar');
});

test('locale accepts only own locale keys', () => {
  assert.equal(resolveLocale('constructor', 'en'), 'en');
  assert.equal(resolveLocale('__proto__', 'fr'), 'fr');
  assert.equal(resolveLocale('toString', undefined), 'ar');
});

test('locale helpers expose RTL/LTR and localized money/date formatting', () => {
  assert.equal(getDirection('ar'), 'rtl');
  assert.equal(getDirection('fr'), 'ltr');
  assert.notEqual(formatMoney(1250, 'DZD', 'fr'), formatMoney(1250, 'DZD', 'ar'));
  assert.match(formatMoney(1250, 'JPY', 'en'), /¥1,250/);
  assert.match(formatMoney(1250, 'USD', 'en'), /\$12\.50/);
  assert.ok(formatDateTime(Date.UTC(2026, 0, 1), 'fr').length > 0);
  assert.equal(translate('ar', 'signIn'), 'تسجيل الدخول');
  assert.equal(translate('en', 'codeSentTo', { email: 'founder@example.test' }), 'Code sent to founder@example.test');
  assert.throws(() => formatMoney(1.2, 'DZD', 'en'), /safe integer/);
  assert.equal(formatMoney(Number.MAX_SAFE_INTEGER - 1, 'USD', 'en'), '$90,071,992,547,409.90');
  assert.equal(formatMoney(Number.MAX_SAFE_INTEGER, 'USD', 'en'), '$90,071,992,547,409.91');
});
