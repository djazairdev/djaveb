import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WorkflowTemplateCatalog, WorkflowTemplateMetadataSchema } from '../src/workflows/index.ts';

const metadata = WorkflowTemplateCatalog[0];

const field = (id, valueType) => ({
  id,
  valueType,
  labelKey: `workflowTemplates.order-confirmation.fields.${id}`,
  required: true,
});

test('catalog field labels must use the exact template namespace', () => {
  const invalid = {
    ...metadata,
    inputFields: metadata.inputFields.map((entry, index) => index === 0
      ? { ...entry, labelKey: 'workflowTemplates.appointment-confirmation.fields.orderReference' }
      : entry),
  };
  const result = WorkflowTemplateMetadataSchema.safeParse(invalid);
  assert.equal(result.success, false);
  if (!result.success) assert.ok(result.error.issues.some((issue) => issue.path.join('.') === 'inputFields.0.labelKey'));
});

test('catalog rejects duplicate field ids before validating ambiguous samples', () => {
  const duplicateField = { ...metadata.inputFields[0], valueType: 'integer' };
  const result = WorkflowTemplateMetadataSchema.safeParse({
    ...metadata,
    inputFields: [...metadata.inputFields, duplicateField],
  });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.error.issues.some((issue) => issue.path.join('.') === `inputFields.${metadata.inputFields.length}.id`));
    assert.equal(result.error.issues.some((issue) => issue.path[0] === 'sampleInputs'), false);
  }
});

test('each required catalog sample is checked against its own field type', () => {
  const result = WorkflowTemplateMetadataSchema.safeParse({
    ...metadata,
    inputFields: [...metadata.inputFields, field('sampleText', 'string'), field('sampleCount', 'integer')],
    sampleInputs: { ...metadata.sampleInputs, sampleText: 'fictional', sampleCount: 2.5 },
  });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.error.issues.some((issue) => issue.path.join('.') === 'sampleInputs.sampleCount'));
    assert.equal(result.error.issues.some((issue) => issue.path.join('.') === 'sampleInputs.sampleText'), false);
  }
});

test('order amount is one sample validated by the shared Money contract', () => {
  const amountField = metadata.inputFields.find((entry) => entry.id === 'amount');
  assert.deepEqual(amountField, {
    id: 'amount',
    valueType: 'money',
    labelKey: 'workflowTemplates.order-confirmation.fields.amount',
    required: true,
  });
  assert.deepEqual(metadata.sampleInputs.amount, { amount_minor: 325000, currency: 'DZD' });
  assert.equal(metadata.inputFields.some((entry) => entry.id === 'amountMinor' || entry.id === 'currency'), false);
  assert.equal(WorkflowTemplateMetadataSchema.safeParse(metadata).success, true);
  for (const invalidAmount of [
    { amount_minor: 325000.5, currency: 'DZD' },
    { amount_minor: 325000, currency: 'ZZZ' },
    { amount_minor: 325000, currency: 'DZD', extra: true },
  ]) {
    assert.equal(WorkflowTemplateMetadataSchema.safeParse({
      ...metadata,
      sampleInputs: { ...metadata.sampleInputs, amount: invalidAmount },
    }).success, false);
  }
});
