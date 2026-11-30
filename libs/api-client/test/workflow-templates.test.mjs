import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WorkflowTemplateCatalog } from '@djaveb/domain/workflows';
import { createApiClient, OrderConfirmationInputSchema, parseMoneyInput } from '../src/index.ts';

const payload = {
  templates: WorkflowTemplateCatalog.map((template) => ({
    template,
    availability: {
      status: 'unavailable',
      missingRequirements: [...template.requiredCapabilities, 'outboundRoute', 'workflowExecutors'],
    },
  })),
  trialAllowance: { status: 'unavailable', reason: 'quota_source_unavailable' },
};

test('typed workflow catalog client validates template availability and passes abort signals', async () => {
  const controller = new AbortController();
  let request;
  const client = createApiClient({
    baseUrl: 'https://staging.ksarjs.com',
    credentials: 'omit',
    fetcher: async (url, init) => {
      request = { path: new URL(url).pathname, init };
      return Response.json(payload);
    },
  });

  const catalog = await client.getWorkflowTemplateCatalog(controller.signal);

  assert.equal(request.path, '/api/v1/workflow-templates');
  assert.equal(request.init.credentials, 'omit');
  assert.equal(request.init.signal, controller.signal);
  assert.deepEqual(catalog.templates.map(({ template }) => template.id), [
    'order-confirmation', 'appointment-confirmation', 'delivery-coordination', 'customer-satisfaction',
  ]);
  assert.ok(catalog.templates.every(({ availability }) => availability.status === 'unavailable'));
  assert.deepEqual(catalog.trialAllowance, { status: 'unavailable', reason: 'quota_source_unavailable' });
});

test('typed workflow catalog client rejects an invalid or simulated catalog entry', async () => {
  const invalidPayload = {
    ...payload,
    templates: [...payload.templates, {
      ...payload.templates[0],
      template: { ...payload.templates[0].template, id: 'ai-receptionist' },
    }],
  };
  const client = createApiClient({ fetcher: async () => Response.json(invalidPayload) });

  await assert.rejects(client.getWorkflowTemplateCatalog());
});

test('typed workflow catalog client preserves the empty catalog state', async () => {
  const client = createApiClient({
    fetcher: async () => Response.json({
      templates: [],
      trialAllowance: { status: 'unavailable', reason: 'quota_source_unavailable' },
    }),
  });

  assert.deepEqual(await client.getWorkflowTemplateCatalog(), {
    templates: [],
    trialAllowance: { status: 'unavailable', reason: 'quota_source_unavailable' },
  });
});

test('the mobile-safe API client surface exposes the shared order schema and money parser', () => {
  assert.equal(OrderConfirmationInputSchema.safeParse(WorkflowTemplateCatalog[0].sampleInputs).success, true);
  assert.equal(OrderConfirmationInputSchema.safeParse({ ...WorkflowTemplateCatalog[0].sampleInputs, quantity: 100 }).success, false);
  assert.deepEqual(parseMoneyInput('3250.00', 'DZD'), { amount_minor: 325000, currency: 'DZD' });
});
