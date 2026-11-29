import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import {
  findWorkflowTemplateVersion,
  getWorkflowTemplateAvailability,
  canonicalWorkflowJson,
  publishWorkflow,
  resolveWorkflowPath,
  validateWorkflowDefinition,
  WorkflowDefinitionJsonSchema,
  WorkflowDefinitionSchema,
  WorkflowLayoutJsonSchema,
  WorkflowLayoutSchema,
  WorkflowTemplateCatalog,
  WorkflowTemplateMetadataSchema,
} from '../src/workflows/index.ts';

const limits = {
  maxNodes: 10,
  maxEdges: 10,
  maxAiCalls: 2,
  maxCalls: 1,
  maxCallDurationSeconds: 180,
  maxRunLifetimeSeconds: 600,
};

const node = (id, type, inputs, outputs, config = {}) => ({ id, type, version: 1, config, inputs, outputs });
const start = node('start', 'trigger.manual', [], [{ id: 'next', valueType: 'string' }]);
const action = node('action', 'workflow.action', [{ id: 'next', valueType: 'string' }], [{ id: 'result', valueType: 'object' }], { reference: 'input.orderReference' });
const finish = node('finish', 'control.end', [{ id: 'result', valueType: 'object' }], []);
const validDefinition = {
  schemaVersion: 1,
  workflowId: 'sample-workflow',
  workflowVersion: 1,
  inputSchema: { type: 'object', properties: { orderReference: { type: 'string' } }, required: ['orderReference'], additionalProperties: false },
  outputSchema: { type: 'object', properties: { status: { type: 'string' } }, required: ['status'], additionalProperties: false },
  policy: { mode: 'explicit_demo', maxCalls: 1, maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 600 },
  nodes: [start, action, finish],
  edges: [
    { from: 'start', fromPort: 'next', to: 'action', toPort: 'next' },
    { from: 'action', fromPort: 'result', to: 'finish', toPort: 'result' },
  ],
};
const registry = [
  { type: 'trigger.manual', version: 1, isTrigger: true, isTerminal: false, configSchema: z.object({}).strict(), inputs: [], outputs: start.outputs, mutuallyExclusiveOutputPorts: [], outputSchema: {}, pathConfigKeys: [], pathConfigValueTypes: {}, resourceUsage: { aiCalls: 0, calls: 0 } },
  { type: 'workflow.action', version: 1, isTrigger: false, isTerminal: false, configSchema: z.object({ reference: z.string() }).strict(), inputs: action.inputs, outputs: action.outputs, mutuallyExclusiveOutputPorts: [], outputSchema: validDefinition.outputSchema, pathConfigKeys: ['reference'], pathConfigValueTypes: { reference: 'string' }, resourceUsage: { aiCalls: 1, calls: 1 } },
  { type: 'control.end', version: 1, isTrigger: false, isTerminal: true, configSchema: z.object({}).strict(), inputs: finish.inputs, outputs: [], mutuallyExclusiveOutputPorts: [], outputSchema: {}, pathConfigKeys: [], pathConfigValueTypes: {}, resourceUsage: { aiCalls: 0, calls: 0 } },
];

test('W01 workflow and layout schemas roundtrip independently through JSON Schema', () => {
  const workflowSchema = JSON.parse(JSON.stringify(WorkflowDefinitionJsonSchema));
  const layoutSchema = JSON.parse(JSON.stringify(WorkflowLayoutJsonSchema));
  const roundtripSchema = z.fromJSONSchema(workflowSchema);
  assert.equal(workflowSchema.type, 'object');
  assert.equal(layoutSchema.type, 'object');
  assert.equal(WorkflowDefinitionSchema.safeParse(JSON.parse(JSON.stringify(validDefinition))).success, true);
  assert.equal(roundtripSchema.safeParse(JSON.parse(JSON.stringify(validDefinition))).success, true);
  assert.equal(roundtripSchema.safeParse({ ...validDefinition, schemaVersion: -1 }).success, false);
  assert.equal(WorkflowLayoutSchema.safeParse({ workflowId: 'sample-workflow', workflowVersion: 1, nodes: [{ nodeId: 'start', x: 8, y: 12 }] }).success, true);
  assert.equal(WorkflowLayoutSchema.safeParse({ ...validDefinition, nodes: [] }).success, false);
  assert.equal(WorkflowDefinitionSchema.safeParse({ ...validDefinition, schemaVersion: 0 }).success, false);
});

test('W02 validator rejects unsupported versions, malformed schemas, invalid limits, and overages', () => {
  assert.equal(validateWorkflowDefinition({ ...validDefinition, schemaVersion: 2 }, registry, limits).issues[0].code, 'UNSUPPORTED_SCHEMA_VERSION');
  assert.equal(validateWorkflowDefinition({ ...validDefinition, extra: true }, registry, limits).issues[0].code, 'INVALID_DEFINITION');
  assert.ok(validateWorkflowDefinition({ ...validDefinition, inputSchema: { type: 'mystery' } }, registry, limits).issues.some((issue) => issue.code === 'INVALID_JSON_SCHEMA'));
  assert.equal(validateWorkflowDefinition(validDefinition, registry, { ...limits, maxNodes: 0 }).issues[0].code, 'INVALID_LIMITS');
  assert.ok(validateWorkflowDefinition(validDefinition, registry, { ...limits, maxNodes: 2 }).issues.some((issue) => issue.code === 'LIMIT_EXCEEDED'));
  const expensiveRegistry = registry.map((contract) => contract.type === 'workflow.action'
    ? { ...contract, resourceUsage: { aiCalls: 3, calls: 1 } }
    : contract);
  assert.ok(validateWorkflowDefinition(validDefinition, expensiveRegistry, limits).issues.some((issue) => issue.code === 'LIMIT_EXCEEDED'));
});

test('W02 malformed limit inputs return INVALID_LIMITS without throwing', () => {
  const getterLimits = { ...limits };
  Object.defineProperty(getterLimits, 'maxNodes', { enumerable: true, get: () => { throw new Error('unexpected getter'); } });
  const classLimits = new (class { constructor() { Object.assign(this, limits); } })();
  const malformedValues = [null, undefined, 12, 'limits', {}, { ...limits, maxNodes: undefined }, getterLimits, classLimits, [...Object.values(limits)]];
  for (const malformed of malformedValues) {
    assert.doesNotThrow(() => validateWorkflowDefinition(validDefinition, registry, malformed));
    const result = validateWorkflowDefinition(validDefinition, registry, malformed);
    assert.equal(result.valid, false);
    if (!result.valid) assert.equal(result.issues[0].code, 'INVALID_LIMITS');
  }
});

test('W02 validator rejects unknown nodes, bad config, ports, dangling refs, joins, cycles, and unreachable nodes', () => {
  const unknown = { ...validDefinition, nodes: [{ ...start, type: 'unregistered.node' }, action, finish] };
  assert.ok(validateWorkflowDefinition(unknown, registry, limits).issues.some((issue) => issue.code === 'UNKNOWN_NODE'));
  const badConfig = { ...validDefinition, nodes: [start, { ...action, config: { reference: 1 } }, finish] };
  assert.ok(validateWorkflowDefinition(badConfig, registry, limits).issues.some((issue) => issue.code === 'INVALID_NODE_CONFIG'));
  const badPorts = { ...validDefinition, nodes: [start, { ...action, inputs: [] }, finish] };
  assert.ok(validateWorkflowDefinition(badPorts, registry, limits).issues.some((issue) => issue.code === 'PORT_MISMATCH'));
  const dangling = { ...validDefinition, edges: [{ ...validDefinition.edges[0], to: 'missing' }, validDefinition.edges[1]] };
  assert.ok(validateWorkflowDefinition(dangling, registry, limits).issues.some((issue) => issue.code === 'DANGLING_EDGE'));
  const duplicateEdge = { ...validDefinition, edges: [...validDefinition.edges, validDefinition.edges[0]] };
  assert.ok(validateWorkflowDefinition(duplicateEdge, registry, limits).issues.some((issue) => issue.code === 'DUPLICATE_EDGE'));
  const fanOut = {
    ...validDefinition,
    nodes: [...validDefinition.nodes, { ...finish, id: 'finishTwo' }],
    edges: [...validDefinition.edges, { from: 'action', fromPort: 'result', to: 'finishTwo', toPort: 'result' }],
  };
  assert.ok(validateWorkflowDefinition(fanOut, registry, limits).issues.some((issue) => issue.code === 'UNSUPPORTED_FAN_OUT'));
  const noTerminalRegistry = registry.map((contract) => contract.type === 'control.end'
    ? { ...contract, isTerminal: false }
    : contract);
  assert.ok(validateWorkflowDefinition(validDefinition, noTerminalRegistry, limits).issues.some((issue) => issue.code === 'INVALID_TERMINAL_COUNT'));
  const wrongPorts = { ...validDefinition, nodes: [start, { ...action, inputs: [{ id: 'next', valueType: 'object' }] }, finish] };
  const wrongPortRegistry = registry.map((contract) => contract.type === 'workflow.action'
    ? { ...contract, inputs: [{ id: 'next', valueType: 'object' }] }
    : contract);
  assert.ok(validateWorkflowDefinition(wrongPorts, wrongPortRegistry, limits).issues.some((issue) => issue.code === 'INCOMPATIBLE_PORTS'));
  const join = { ...validDefinition, nodes: [start, action, { ...action, id: 'other', config: { reference: 'input.orderReference' } }, finish], edges: [...validDefinition.edges, { from: 'other', fromPort: 'result', to: 'finish', toPort: 'result' }] };
  assert.ok(validateWorkflowDefinition(join, registry, limits).issues.some((issue) => issue.code === 'AMBIGUOUS_JOIN'));
  const secondRoot = { ...validDefinition, nodes: [...validDefinition.nodes, { ...start, id: 'second' }] };
  assert.ok(validateWorkflowDefinition(secondRoot, registry, limits).issues.some((issue) => issue.code === 'INVALID_ROOT_COUNT'));
  const cycle = { ...validDefinition, edges: [...validDefinition.edges, { from: 'finish', fromPort: 'result', to: 'action', toPort: 'next' }] };
  assert.ok(validateWorkflowDefinition(cycle, registry, limits).issues.some((issue) => issue.code === 'CYCLE'));
  const disconnectedCycle = {
    ...validDefinition,
    nodes: [...validDefinition.nodes, { ...action, id: 'loopOne' }, { ...action, id: 'loopTwo' }],
    edges: [...validDefinition.edges,
      { from: 'loopOne', fromPort: 'result', to: 'loopTwo', toPort: 'next' },
      { from: 'loopTwo', fromPort: 'result', to: 'loopOne', toPort: 'next' }],
  };
  assert.ok(validateWorkflowDefinition(disconnectedCycle, registry, limits).issues.some((issue) => issue.code === 'CYCLE'));
  const unreachable = { ...validDefinition, nodes: [...validDefinition.nodes, { ...finish, id: 'unused' }] };
  assert.ok(validateWorkflowDefinition(unreachable, registry, limits).issues.some((issue) => issue.code === 'UNREACHABLE_NODE'));
});

test('W02 typed paths reject malformed, unknown, future, and wrong-type references', () => {
  const outputSchemas = new Map([['action', validDefinition.outputSchema]]);
  assert.deepEqual(resolveWorkflowPath('input.orderReference', validDefinition.inputSchema, outputSchemas), { ok: true, valueType: 'string' });
  assert.deepEqual(resolveWorkflowPath('input.missing', validDefinition.inputSchema, outputSchemas), { ok: false });
  assert.deepEqual(resolveWorkflowPath('input.orderReference.constructor', validDefinition.inputSchema, outputSchemas), { ok: false });
  assert.deepEqual(resolveWorkflowPath('steps.action.output.status', validDefinition.inputSchema, outputSchemas), { ok: true, valueType: 'string' });
  assert.deepEqual(resolveWorkflowPath('steps.unknown.output.status', validDefinition.inputSchema, outputSchemas), { ok: false });
  const optionalInput = { type: 'object', properties: { optionalReference: { type: 'string' } }, required: [], additionalProperties: false };
  const optionalOutput = { type: 'object', properties: { optionalStatus: { type: 'string' } }, additionalProperties: false };
  assert.deepEqual(resolveWorkflowPath('input.optionalReference', optionalInput, outputSchemas), { ok: false });
  assert.deepEqual(resolveWorkflowPath('steps.action.output.optionalStatus', validDefinition.inputSchema, new Map([['action', optionalOutput]])), { ok: false });
  const optionalPath = {
    ...validDefinition,
    inputSchema: optionalInput,
    nodes: [start, { ...action, config: { reference: 'input.optionalReference' } }, finish],
  };
  assert.ok(validateWorkflowDefinition(optionalPath, registry, limits).issues.some((issue) => issue.code === 'INVALID_PATH'));
  const malformed = { ...validDefinition, nodes: [start, { ...action, config: { reference: 'input.' } }, finish] };
  assert.ok(validateWorkflowDefinition(malformed, registry, limits).issues.some((issue) => issue.code === 'INVALID_PATH'));
  const future = { ...validDefinition, nodes: [start, { ...action, config: { reference: 'steps.finish.output.status' } }, finish] };
  assert.ok(validateWorkflowDefinition(future, registry, limits).issues.some((issue) => issue.code === 'INVALID_PATH'));
  const wrongTypeRegistry = registry.map((contract) => contract.type === 'workflow.action'
    ? { ...contract, outputSchema: { type: 'object', properties: { status: { type: 'number' } }, required: ['status'] } }
    : contract);
  const wrongType = { ...validDefinition, nodes: [start, { ...action, config: { reference: 'steps.action.output.status' } }, finish] };
  assert.ok(validateWorkflowDefinition(wrongType, wrongTypeRegistry, limits).issues.some((issue) => issue.code === 'INVALID_PATH'));
});

test('W03 canonical digest ignores node, edge, and port order but changes for executable content', async () => {
  const published = await publishWorkflow(validDefinition, registry, limits);
  assert.equal(published.ok, true);
  if (!published.ok) return;
  const reordered = await publishWorkflow({ ...validDefinition, nodes: [...validDefinition.nodes].reverse(), edges: [...validDefinition.edges].reverse() }, registry, limits);
  assert.equal(reordered.ok, true);
  if (!reordered.ok) return;
  assert.equal(published.snapshot.digest, reordered.snapshot.digest);
  const changed = await publishWorkflow({ ...validDefinition, policy: { ...validDefinition.policy, maxCalls: 2 } }, registry, { ...limits, maxCalls: 2 });
  assert.equal(changed.ok, true);
  if (changed.ok) assert.notEqual(published.snapshot.digest, changed.snapshot.digest);
  const reorderedObjectKeys = {
    ...validDefinition,
    policy: { maxRunLifetimeSeconds: 600, maxCallDurationSeconds: 180, maxCalls: 1, mode: 'explicit_demo' },
    inputSchema: { additionalProperties: false, required: ['orderReference'], properties: { orderReference: { type: 'string' } }, type: 'object' },
  };
  const reorderedKeysResult = await publishWorkflow(reorderedObjectKeys, registry, limits);
  assert.equal(reorderedKeysResult.ok, true);
  if (reorderedKeysResult.ok) assert.equal(published.snapshot.digest, reorderedKeysResult.snapshot.digest);
  const multiPortAction = {
    ...action,
    inputs: [...action.inputs, { id: 'context', valueType: 'object' }],
    outputs: [...action.outputs, { id: 'audit', valueType: 'string' }],
  };
  const multiPortFinish = { ...finish, inputs: [...finish.inputs, { id: 'audit', valueType: 'string' }] };
  const multiPortDefinition = { ...validDefinition, nodes: [start, multiPortAction, multiPortFinish] };
  const multiPortRegistry = registry.map((contract) => contract.type === 'workflow.action'
    ? { ...contract, inputs: multiPortAction.inputs, outputs: multiPortAction.outputs }
    : contract.type === 'control.end'
      ? { ...contract, inputs: multiPortFinish.inputs }
      : contract);
  const multiPortPublished = await publishWorkflow(multiPortDefinition, multiPortRegistry, limits);
  const reorderedPorts = {
    ...multiPortDefinition,
    nodes: multiPortDefinition.nodes.map((entry) => ({
      ...entry,
      inputs: [...entry.inputs].reverse(),
      outputs: [...entry.outputs].reverse(),
    })),
  };
  const reorderedPortsPublished = await publishWorkflow(reorderedPorts, multiPortRegistry, limits);
  assert.equal(multiPortPublished.ok, true);
  assert.equal(reorderedPortsPublished.ok, true);
  if (multiPortPublished.ok && reorderedPortsPublished.ok) {
    assert.equal(multiPortPublished.snapshot.digest, reorderedPortsPublished.snapshot.digest);
  }
  assert.equal(canonicalWorkflowJson(validDefinition).includes('layout'), false);
  const visualLayout = { workflowId: 'sample-workflow', workflowVersion: 1, nodes: [{ nodeId: 'start', x: 900, y: 700 }] };
  assert.equal(WorkflowLayoutSchema.safeParse(visualLayout).success, true);
});

test('W03 publication validates before freezing a detached immutable snapshot', async () => {
  const invalid = await publishWorkflow({ ...validDefinition, edges: [] }, registry, limits);
  assert.equal(invalid.ok, false);
  const input = structuredClone(validDefinition);
  const published = await publishWorkflow(input, registry, limits);
  assert.equal(published.ok, true);
  if (!published.ok) return;
  input.nodes[1].config.reference = 'input.changed';
  assert.equal(published.snapshot.definition.nodes.find((entry) => entry.id === 'action').config.reference, 'input.orderReference');
  assert.equal(Object.isFrozen(published.snapshot), true);
  assert.equal(Object.isFrozen(published.snapshot.definition.nodes), true);
  assert.throws(() => { published.snapshot.definition.workflowId = 'changed'; }, TypeError);
  assert.match(published.snapshot.digest, /^sha256:v1:[a-f0-9]{64}$/);
});

test('W03 exposes four exact immutable outbound versions and no inbound receptionist', () => {
  assert.deepEqual(WorkflowTemplateCatalog.map((entry) => entry.id), [
    'order-confirmation', 'appointment-confirmation', 'delivery-coordination', 'customer-satisfaction',
  ]);
  assert.equal(WorkflowTemplateCatalog.every((entry) => Object.isFrozen(entry)), true);
  assert.equal(findWorkflowTemplateVersion(WorkflowTemplateCatalog, 'order-confirmation', 1).status, 'found');
  assert.equal(findWorkflowTemplateVersion(WorkflowTemplateCatalog, 'order-confirmation', 2).status, 'missing');
  assert.equal(findWorkflowTemplateVersion([...WorkflowTemplateCatalog, WorkflowTemplateCatalog[0]], 'order-confirmation', 1).status, 'duplicate');
  assert.equal(WorkflowTemplateCatalog.some((entry) => entry.id === 'ai-receptionist'), false);
  const metadata = WorkflowTemplateCatalog[0];
  assert.equal(metadata.testCases.some((testCase) => !metadata.outcomes.includes(testCase.expectedOutcome)), false);
  assert.equal(WorkflowTemplateMetadataSchema.safeParse({ ...metadata, sampleInputs: {} }).success, false);
  assert.equal(WorkflowTemplateMetadataSchema.safeParse({
    ...metadata,
    nameKey: 'workflowTemplates.appointment-confirmation.name',
    disclosureKeys: ['workflowTemplates.appointment-confirmation.disclosures.fictional-data'],
  }).success, false);
  const sampleTypeCases = [
    { valueType: 'string', sample: 'fictional', invalid: 1 },
    { valueType: 'integer', sample: 3, invalid: 3.5 },
    { valueType: 'number', sample: 2.5, invalid: '2.5' },
    { valueType: 'boolean', sample: true, invalid: null },
    { valueType: 'null', sample: null, invalid: false },
    { valueType: 'array', sample: ['fictional'], invalid: {} },
    { valueType: 'object', sample: { code: 'SYNTH' }, invalid: [] },
  ];
  for (const [index, sampleTypeCase] of sampleTypeCases.entries()) {
    const fieldId = `sampleField${index}`;
    const extendedMetadata = {
      ...metadata,
      inputFields: [...metadata.inputFields, {
        id: fieldId,
        valueType: sampleTypeCase.valueType,
        labelKey: `workflowTemplates.order-confirmation.fields.${fieldId}`,
        required: true,
      }],
      sampleInputs: { ...metadata.sampleInputs, [fieldId]: sampleTypeCase.sample },
    };
    assert.equal(WorkflowTemplateMetadataSchema.safeParse(extendedMetadata).success, true);
    assert.equal(WorkflowTemplateMetadataSchema.safeParse({
      ...extendedMetadata,
      sampleInputs: { ...extendedMetadata.sampleInputs, [fieldId]: sampleTypeCase.invalid },
    }).success, false);
  }
  assert.equal(getWorkflowTemplateAvailability(metadata, {
    outboundRoute: 'unverified',
    workflowExecutors: 'unverified',
    capabilities: { cloudflareApi: 'verified', outboundTelephony: 'verified', voiceAgent: 'verified', workflowExecution: 'verified' },
  }).status, 'unavailable');
  assert.equal(getWorkflowTemplateAvailability(metadata, {
    outboundRoute: 'verified',
    workflowExecutors: 'verified',
    capabilities: { cloudflareApi: 'verified', outboundTelephony: 'verified', voiceAgent: 'verified', workflowExecution: 'verified' },
  }).status, 'available');
  assert.equal(getWorkflowTemplateAvailability(metadata, {
    outboundRoute: 'verified',
    workflowExecutors: 'verified',
    capabilities: { cloudflareApi: 'verified', outboundTelephony: 'unavailable', voiceAgent: 'verified', workflowExecution: 'verified' },
  }).status, 'unavailable');
  assert.equal(WorkflowTemplateCatalog.some((entry) => JSON.stringify(entry).match(/\+?\d{8,}/) !== null), false);
});
