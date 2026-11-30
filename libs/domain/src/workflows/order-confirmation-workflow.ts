import { z } from 'zod';
import type { WorkflowDefinition, WorkflowNode, WorkflowEdge } from './schema.ts';
import { SyntheticOrderMoneySchema } from '../orders/schema.ts';
import { WorkflowTemplateCatalog } from './catalog.ts';
import { CoreWorkflowNodeRegistry } from './runtime-contracts.ts';
import { VoiceCallTemplateContract } from './voice-call-contract.ts';

const orderTemplate = WorkflowTemplateCatalog.find((template) => template.id === 'order-confirmation');
if (orderTemplate === undefined) throw new Error('Order confirmation metadata is required for its workflow contract.');
const orderOutcomes = orderTemplate.outcomes;

export const OrderConfirmationInputSchema = z.object({
  orderReference: z.string().min(1).max(48),
  item: z.string().min(1).max(120),
  amount: SyntheticOrderMoneySchema,
  quantity: z.number().int().min(1).max(99),
  deliveryArea: z.string().min(1).max(120),
}).strict();
const orderInputJsonSchema: WorkflowDefinition['inputSchema'] = {
  type: 'object',
  properties: {
    orderReference: { type: 'string', minLength: 1, maxLength: 48 },
    item: { type: 'string', minLength: 1, maxLength: 120 },
    amount: {
      type: 'object',
      properties: { amount_minor: { type: 'integer', minimum: 0, maximum: 100_000_000 }, currency: { type: 'string', const: 'DZD' } },
      required: ['amount_minor', 'currency'],
      additionalProperties: false,
    },
    quantity: { type: 'integer', minimum: 1, maximum: 99 },
    deliveryArea: { type: 'string', minLength: 1, maxLength: 120 },
  },
  required: ['orderReference', 'item', 'amount', 'quantity', 'deliveryArea'],
  additionalProperties: false,
};
const orderOutputJsonSchema: WorkflowDefinition['outputSchema'] = {
  type: 'object',
  properties: { status: { type: 'string', enum: orderOutcomes } },
  required: ['status'],
  additionalProperties: false,
};

const port = (id: string) => ({ id, valueType: 'object' as const });
const endNode = (id: string, status: string): WorkflowNode => ({
  id,
  type: 'control.end',
  version: 1,
  config: { result: { status } },
  inputs: [port('result')],
  outputs: [],
});
const outcomeNodes = orderOutcomes.map((status) => endNode(`finish-${status.replaceAll('_', '-')}`, status));
const outcomeEdges: WorkflowEdge[] = orderOutcomes.map((status) => ({
  from: 'route-outcome',
  fromPort: status,
  to: `finish-${status.replaceAll('_', '-')}`,
  toPort: 'result',
}));

export const OrderConfirmationWorkflowDefinition: WorkflowDefinition = {
  schemaVersion: 1,
  workflowId: 'order-confirmation',
  workflowVersion: 1,
  inputSchema: orderInputJsonSchema,
  outputSchema: orderOutputJsonSchema,
  policy: { mode: 'explicit_demo', maxCalls: 1, maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 600 },
  nodes: [
    { id: 'start', type: 'trigger.manual', version: 1, config: {}, inputs: [], outputs: [port('next')] },
    {
      id: 'call',
      type: 'voice.call',
      version: 1,
      config: {
        templateId: 'order-confirmation',
        templateVersion: 1,
        agentVersion: 'order-confirmation-v1',
        direction: 'outbound',
        inputRef: 'input',
      },
      inputs: [port('context')],
      outputs: [port('result')],
    },
    {
      id: 'route-outcome',
      type: 'logic.switch',
      version: 1,
      config: {
        valueRef: 'steps.call.output.status',
        cases: orderOutcomes.filter((status) => status !== 'uncertain'),
        defaultPort: 'uncertain',
      },
      inputs: [port('context')],
      outputs: orderOutcomes.map(port),
    },
    ...outcomeNodes,
  ],
  edges: [
    { from: 'start', fromPort: 'next', to: 'call', toPort: 'context' },
    { from: 'call', fromPort: 'result', to: 'route-outcome', toPort: 'context' },
    ...outcomeEdges,
  ],
};

export const OrderConfirmationWorkflowRegistry = [...CoreWorkflowNodeRegistry, VoiceCallTemplateContract] as const;
export const OrderConfirmationSampleInput = OrderConfirmationInputSchema.parse(orderTemplate.sampleInputs);
