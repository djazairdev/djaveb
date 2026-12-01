import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DemoCallRequestSchema } from '../src/demo-call/schemas.ts';

const base = { callType: 'order-confirmation', callLanguage: 'darija', consent: true };

test('demo call schema canonicalizes Algerian mobile variants', () => {
  const variants = [
    '0550123456',
    '550123456',
    '+213550123456',
    '+213 550 12 34 56',
    '00213550123456',
    '213550123456',
    '0550-123-456',
    '0650123456',
    '0750123456',
    '+2130550123456',
    '٠٥٥٠١٢٣٤٥٦',
    '۰۵۵۰۱۲۳۴۵۶',
  ];
  for (const phone of variants) {
    const parsed = DemoCallRequestSchema.safeParse({ ...base, phone });
    assert.equal(parsed.success, true, phone);
    if (parsed.success) assert.match(parsed.data.phone, /^\+213[567]\d{8}$/);
  }
  assert.equal(DemoCallRequestSchema.parse({ ...base, phone: '0550123456' }).phone, '+213550123456');
  assert.equal(DemoCallRequestSchema.parse({ ...base, phone: '٠٥٥٠١٢٣٤٥٦' }).phone, '+213550123456');
  assert.equal(DemoCallRequestSchema.parse({ ...base, phone: '+213 650 12 34 56' }).phone, '+213650123456');
});

test('demo call schema rejects invalid phones and missing consent', () => {
  const invalidPhones = ['', '0412345678', '055012345', '05501234567', '+33612345678', '05501234ab', '+213450123456'];
  for (const phone of invalidPhones) {
    assert.equal(DemoCallRequestSchema.safeParse({ ...base, phone }).success, false, phone);
  }
  assert.equal(DemoCallRequestSchema.safeParse({ ...base, phone: '0550123456', consent: false }).success, false);
  assert.equal(DemoCallRequestSchema.safeParse({ callType: 'other', callLanguage: 'darija', phone: '0550123456', consent: true }).success, false);
  assert.equal(DemoCallRequestSchema.safeParse({ callType: 'order-confirmation', callLanguage: 'spanish', phone: '0550123456', consent: true }).success, false);
  assert.equal(DemoCallRequestSchema.safeParse({ ...base, phone: '0550123456', extra: true }).success, false);
  for (const language of ['darija', 'arabic', 'french']) {
    assert.equal(DemoCallRequestSchema.safeParse({ ...base, phone: '0550123456', callLanguage: language }).success, true, language);
  }
});
