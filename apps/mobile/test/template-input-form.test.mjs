import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getOrderTemplateSampleDraft, validateOrderTemplateDraft } from '../src/features/catalog/form.ts';

const orderTemplate = {
  availability: { status: 'unavailable', reason: 'calls_unavailable' },
  template: {
    id: 'order-confirmation',
    version: 1,
    inputFields: [
      { id: 'orderReference', valueType: 'string', labelKey: 'workflowTemplates.order-confirmation.fields.orderReference', required: true },
      { id: 'item', valueType: 'string', labelKey: 'workflowTemplates.order-confirmation.fields.item', required: true },
      { id: 'amount', valueType: 'money', labelKey: 'workflowTemplates.order-confirmation.fields.amount', required: true },
      { id: 'quantity', valueType: 'integer', labelKey: 'workflowTemplates.order-confirmation.fields.quantity', required: true },
      { id: 'deliveryArea', valueType: 'string', labelKey: 'workflowTemplates.order-confirmation.fields.deliveryArea', required: true },
    ],
    sampleInputs: { orderReference: 'SAMPLE-204', item: 'Linen tablecloth', amount: { amount_minor: 325000, currency: 'DZD' }, quantity: 2, deliveryArea: 'Bir Mourad Rais' },
  },
};

const sample = (locale = 'en') => getOrderTemplateSampleDraft(orderTemplate, locale);

test('sample-fill comes from the order catalog entry and remains valid for each supported locale', () => {
  for (const locale of ['ar', 'fr', 'en']) {
    const draft = sample(locale);
    assert.ok(draft);
    assert.equal(draft.orderReference, 'SAMPLE-204');
    assert.equal(draft.item, 'Linen tablecloth');
    assert.equal(validateOrderTemplateDraft(orderTemplate, draft, locale).success, true);
  }
  assert.equal(sample('en').amount, '3250.00');
});

test('required and malformed fields report field-scoped errors', () => {
  const validDraft = sample();
  const missing = validateOrderTemplateDraft(orderTemplate, { ...validDraft, item: '   ' }, 'en');
  assert.deepEqual(missing.errors, { item: 'required' });

  const badAmount = validateOrderTemplateDraft(orderTemplate, { ...validDraft, amount: '3,2,50' }, 'en');
  assert.equal(badAmount.success, false);
  assert.equal(badAmount.errors.amount, 'amount');

  const badQuantity = validateOrderTemplateDraft(orderTemplate, { ...validDraft, quantity: '2x' }, 'en');
  assert.equal(badQuantity.success, false);
  assert.equal(badQuantity.errors.quantity, 'invalid');
});

test('shared order schema enforces integer bounds and amount bounds', () => {
  const validDraft = sample();
  for (const quantity of ['0', '100']) {
    const result = validateOrderTemplateDraft(orderTemplate, { ...validDraft, quantity }, 'en');
    assert.equal(result.success, false);
    assert.equal(result.errors.quantity, 'invalid');
  }
  const excessiveAmount = validateOrderTemplateDraft(orderTemplate, { ...validDraft, amount: '1000001.00' }, 'en');
  assert.equal(excessiveAmount.success, false);
  assert.equal(excessiveAmount.errors.amount, 'amount');
});

test('form refuses unsupported template identifiers and metadata fields', () => {
  const anotherTemplate = { ...orderTemplate, template: { ...orderTemplate.template, id: 'appointment-confirmation' } };
  assert.equal(getOrderTemplateSampleDraft(anotherTemplate, 'en'), undefined);
  assert.equal(validateOrderTemplateDraft(anotherTemplate, {}, 'en').success, false);
  const unsupported = {
    ...orderTemplate,
    template: { ...orderTemplate.template, inputFields: [...orderTemplate.template.inputFields, { id: 'customerPhone', valueType: 'string', labelKey: 'x', required: true }] },
  };
  assert.equal(getOrderTemplateSampleDraft(unsupported, 'en'), undefined);
  assert.equal(validateOrderTemplateDraft(unsupported, sample(), 'en').success, false);
  const futureVersion = { ...orderTemplate, template: { ...orderTemplate.template, version: 2 } };
  assert.equal(getOrderTemplateSampleDraft(futureVersion, 'en'), undefined);
  assert.deepEqual(validateOrderTemplateDraft(futureVersion, sample(), 'en'), {
    success: false,
    errors: { _form: 'unsupported' },
  });
});
