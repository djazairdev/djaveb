import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDirection, translate } from '../src/index.ts';

const templateCopyKeys = [
  ['workflowTemplates.order-confirmation.name', 'workflowTemplates.order-confirmation.description'],
  ['workflowTemplates.appointment-confirmation.name', 'workflowTemplates.appointment-confirmation.description'],
  ['workflowTemplates.delivery-coordination.name', 'workflowTemplates.delivery-coordination.description'],
  ['workflowTemplates.customer-satisfaction.name', 'workflowTemplates.customer-satisfaction.description'],
];

test('every outbound catalog name and description is localized in Arabic, French, and English', () => {
  for (const locale of ['ar', 'fr', 'en']) {
    for (const [nameKey, descriptionKey] of templateCopyKeys) {
      assert.notEqual(translate(locale, nameKey), nameKey);
      assert.notEqual(translate(locale, descriptionKey), descriptionKey);
    }
  }

  assert.equal(getDirection('ar'), 'rtl');
  assert.equal(getDirection('fr'), 'ltr');
  assert.equal(getDirection('en'), 'ltr');
});

test('catalog copy describes use cases without claiming a call or quota is ready', () => {
  assert.equal(translate('en', 's05CallingUnavailable'), 'Calling is unavailable');
  assert.notEqual(translate('en', 's05Empty'), 's05Empty');
  assert.notEqual(translate('fr', 's05Empty'), 's05Empty');
  assert.notEqual(translate('ar', 's05Empty'), 's05Empty');
  assert.equal(translate('en', 's05AllowanceUnavailable'), 'Trial allowance unavailable');
  assert.equal(translate('ar', 's05AllowanceUnavailable'), 'رصيد المكالمات التجريبي غير متاح.');
  assert.equal(translate('fr', 's05AllowanceUnavailable'), 'Le quota d’essai est indisponible.');
});

test('unavailable call review copy is localized and Arabic uses RTL', () => {
  const keys = [
    's07Step',
    's07Title',
    's07Subtitle',
    's07UnavailableTitle',
    's07UnavailableBody',
    's07LocalCheck',
    's07ViewAvailability',
    's07BackToCatalog',
    's07InsetsUnavailable',
  ];

  for (const locale of ['ar', 'fr', 'en']) {
    for (const key of keys) assert.notEqual(translate(locale, key), key);
  }

  assert.equal(getDirection('ar'), 'rtl');
  assert.equal(translate('en', 's07UnavailableTitle'), 'Calling is unavailable');
  assert.match(translate('fr', 's07UnavailableBody'), /aucun appel n’a démarré/);
});
