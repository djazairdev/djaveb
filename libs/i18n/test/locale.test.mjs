import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDateTime, formatMoney, formatMoneyInput, getDirection, normalizeLocalizedNumberInput, resolveLocale, translate } from '../src/locale.ts';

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

test('money input stays integer-safe and localized digits normalize without accepting grouping', () => {
  assert.equal(formatMoneyInput(325000, 'DZD', 'en'), '3250.00');
  assert.equal(formatMoneyInput(325000, 'DZD', 'fr'), '3250,00');
  assert.equal(normalizeLocalizedNumberInput('٣٢٥٠٫٠٠', 'ar'), '3250.00');
  assert.equal(normalizeLocalizedNumberInput('٣٬٢٥٠٫٠٠', 'ar'), '3٬250.00');
  assert.throws(() => formatMoneyInput(1.5, 'DZD', 'en'), /safe integer/);
});

test('S02 readiness copy is localized and respects Arabic RTL and French/English LTR', () => {
  for (const locale of ['ar', 'fr', 'en']) {
    assert.notEqual(translate(locale, 's02Title'), 's02Title');
    assert.notEqual(translate(locale, 's02RxInstructions'), 's02RxInstructions');
  }
  assert.equal(getDirection('ar'), 'rtl');
  assert.equal(getDirection('fr'), 'ltr');
  assert.equal(getDirection('en'), 'ltr');
  assert.match(translate('ar', 's02RxInstructions'), /لا ينفّذ مكالمات/);
  assert.match(translate('fr', 's02ApiDescription'), /uniquement/);
  assert.match(translate('en', 's02PhoneRationale'), /ICCID/);
});

test('S02 identifies the Android calling-service API feature without claiming cellular calls are unavailable', () => {
  assert.match(translate('en', 's02TelephonyCallingFeature'), /Android.*calling-service API feature/);
  assert.match(translate('fr', 's02TelephonyCallingFeature'), /API Android.*appels/);
  assert.match(translate('ar', 's02TelephonyCallingFeature'), /Android.*المكالمات الهاتفية/);
});

test('S01 welcome disclosures and locale recovery are translated in all supported languages', () => {
  for (const locale of ['ar', 'fr', 'en']) {
    assert.notEqual(translate(locale, 's01Title'), 's01Title');
    assert.notEqual(translate(locale, 's01Introduction'), 's01Introduction');
    assert.notEqual(translate(locale, 's01CarrierNotice'), 's01CarrierNotice');
    assert.notEqual(translate(locale, 's01NoAccount'), 's01NoAccount');
    assert.notEqual(translate(locale, 's01LocaleLoadError'), 's01LocaleLoadError');
    assert.notEqual(translate(locale, 's01LocaleSaveError'), 's01LocaleSaveError');
  }
  assert.match(translate('en', 's01Introduction'), /Android.*default phone app.*approved recipient.*Shizuku.*later.*M19.*not needed to place this test call/);
  assert.match(translate('fr', 's01CarrierNotice'), /facturer/);
  assert.match(translate('fr', 's01Introduction'), /téléphone Android.*application téléphone par défaut.*destinataire approuvé.*Shizuku.*futurs tests audio\/média M19.*ne sert pas à passer cet appel de test/);
  assert.match(translate('ar', 's01Introduction'), /هاتف Android.*تعيين Djaveb كتطبيق الهاتف الافتراضي.*مستلمًا معتمدًا.*Shizuku.*لاحقًا.*M19.*ليست مطلوبة لإجراء مكالمة الاختبار/);
});
