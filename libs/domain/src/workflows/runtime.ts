import { z } from 'zod';
import { WorkflowDefinitionSchema, type WorkflowDefinition, type WorkflowNode } from './schema.ts';
import { CoreWorkflowNodeRegistry } from './runtime-contracts.ts';
import { readWorkflowPath } from './paths.ts';
import { executeWorkflowTransform } from './transform.ts';
import { validateWorkflowDefinition, type WorkflowValidationLimits } from './validation.ts';

const jsonValueSchema = z.json();

export const WorkflowRunStatusSchema = z.enum([
  'created', 'validated', 'running', 'succeeded', 'failed', 'cancelled', 'uncertain',
]);

export const WorkflowStepRecordSchema = z.object({
  nodeId: z.string(),
  nodeType: z.string(),
  status: z.enum(['succeeded', 'failed', 'uncertain']),
  selectedPort: z.string().optional(),
  output: z.json().optional(),
  failureCode: z.enum([
    'INVALID_REFERENCE', 'INVALID_RESULT', 'INVALID_GRAPH', 'OUTPUT_TOO_LARGE',
    'EXECUTOR_MISSING', 'EXECUTOR_FAILED', 'EXECUTOR_TIMEOUT', 'EXECUTOR_CANCELLED', 'SIDE_EFFECT_OUTCOME_UNKNOWN',
  ]).optional(),
}).strict();

export const WorkflowRunRecordSchema = z.object({
  runId: z.string(),
  workflowId: z.string(),
  workflowVersion: z.number().int().positive(),
  status: WorkflowRunStatusSchema,
  stateTransitions: z.array(WorkflowRunStatusSchema),
  steps: z.array(WorkflowStepRecordSchema),
  result: z.json().optional(),
  failureCode: z.enum([
    'INVALID_RUN_ID', 'INVALID_LIMITS', 'INVALID_DEFINITION', 'INVALID_INPUT', 'INVALID_REFERENCE',
    'INVALID_RESULT', 'INVALID_GRAPH', 'OUTPUT_TOO_LARGE', 'EXECUTOR_MISSING', 'EXECUTOR_FAILED',
    'EXECUTOR_TIMEOUT', 'EXECUTOR_CANCELLED', 'SIDE_EFFECT_OUTCOME_UNKNOWN',
  ]).optional(),
}).strict();

export type WorkflowRunRecord = z.infer<typeof WorkflowRunRecordSchema>;
export type WorkflowStepRecord = z.infer<typeof WorkflowStepRecordSchema>;
export type WorkflowRunFailureCode = NonNullable<WorkflowRunRecord['failureCode']>;

export const WorkflowRunCommandSchema = z.object({
  runId: z.string().min(1).max(128),
  definition: z.unknown(),
  input: z.unknown(),
  stopRequested: z.boolean().optional(),
}).strict();

export type WorkflowRunCommand = z.infer<typeof WorkflowRunCommandSchema>;

export const transitionWorkflowRun = (record: WorkflowRunRecord, status: WorkflowRunRecord['status']): WorkflowRunRecord => ({
  ...record,
  status,
  stateTransitions: [...record.stateTransitions, status],
});

export const failWorkflowRun = (
  record: WorkflowRunRecord,
  failureCode: WorkflowRunFailureCode,
  step?: WorkflowStepRecord,
): WorkflowRunRecord => {
  const failed = transitionWorkflowRun(record, 'failed');
  return {
    ...failed,
    steps: step === undefined ? failed.steps : [...failed.steps, step],
    failureCode,
  };
};

export const createFailedWorkflowStep = (node: WorkflowNode, code: WorkflowStepRecord['failureCode']): WorkflowStepRecord => ({
  nodeId: node.id,
  nodeType: node.type,
  status: 'failed',
  failureCode: code,
});

export const createUncertainWorkflowStep = (node: WorkflowNode): WorkflowStepRecord => ({
  nodeId: node.id,
  nodeType: node.type,
  status: 'uncertain',
  failureCode: 'SIDE_EFFECT_OUTCOME_UNKNOWN',
});

export const markWorkflowRunUncertain = (record: WorkflowRunRecord, node: WorkflowNode): WorkflowRunRecord => {
  const uncertain = transitionWorkflowRun(record, 'uncertain');
  return {
    ...uncertain,
    steps: [...uncertain.steps, createUncertainWorkflowStep(node)],
    failureCode: 'SIDE_EFFECT_OUTCOME_UNKNOWN',
  };
};

export const validateWorkflowInput = (definition: WorkflowDefinition, input: unknown): { ok: true; value: unknown } | { ok: false } => {
  try {
    const result = z.fromJSONSchema(definition.inputSchema).safeParse(input);
    return result.success ? { ok: true, value: result.data } : { ok: false };
  } catch {
    return { ok: false };
  }
};

export const validateWorkflowOutput = (definition: WorkflowDefinition, output: unknown): { ok: true; value: unknown } | { ok: false } => {
  try {
    const result = z.fromJSONSchema(definition.outputSchema).safeParse(output);
    return result.success ? { ok: true, value: result.data } : { ok: false };
  } catch {
    return { ok: false };
  }
};

export const executeCoreWorkflowStep = (
  node: WorkflowNode,
  input: unknown,
  stepOutputs: ReadonlyMap<string, unknown>,
): { ok: true; output: unknown; selectedPort?: string } | { ok: false; failureCode: WorkflowStepRecord['failureCode'] } => {
  if (node.type === 'trigger.manual') return { ok: true, output: input, selectedPort: 'next' };
  if (node.type === 'logic.condition') {
    const reference = readWorkflowPath(String(node.config.valueRef), input, stepOutputs);
    if (!reference.ok || typeof reference.value !== 'boolean') return { ok: false, failureCode: 'INVALID_REFERENCE' };
    return { ok: true, output: { value: reference.value }, selectedPort: reference.value ? 'true' : 'false' };
  }
  if (node.type === 'logic.switch') {
    const reference = readWorkflowPath(String(node.config.valueRef), input, stepOutputs);
    const cases = node.config.cases;
    const defaultPort = node.config.defaultPort;
    if (!reference.ok || typeof reference.value !== 'string' || !Array.isArray(cases) || typeof defaultPort !== 'string') {
      return { ok: false, failureCode: 'INVALID_REFERENCE' };
    }
    const selectedPort = cases.includes(reference.value) ? reference.value : defaultPort;
    return { ok: true, output: { value: reference.value }, selectedPort };
  }
  if (node.type === 'data.transform') return executeWorkflowTransform(node.config, input, stepOutputs);
  if (node.type === 'control.end') {
    let result: unknown;
    if (Object.hasOwn(node.config, 'result')) result = node.config.result;
    else {
      const reference = readWorkflowPath(String(node.config.resultRef), input, stepOutputs);
      if (!reference.ok) return { ok: false, failureCode: 'INVALID_REFERENCE' };
      result = reference.value;
    }
    if (typeof result === 'object' && result !== null && !Array.isArray(result)) return { ok: true, output: result };
    return { ok: true, output: { status: result } };
  }
  return { ok: false, failureCode: 'INVALID_GRAPH' };
};

export const createWorkflowRunRecord = (runId: string, definition: WorkflowDefinition): WorkflowRunRecord => ({
  runId,
  workflowId: definition.workflowId,
  workflowVersion: definition.workflowVersion,
  status: 'created',
  stateTransitions: ['created'],
  steps: [],
});

export const createInvalidWorkflowRunRecord = (runId: string, failureCode: WorkflowRunFailureCode): WorkflowRunRecord => ({
  runId,
  workflowId: 'invalid-workflow',
  workflowVersion: 1,
  status: 'failed',
  stateTransitions: ['created', 'failed'],
  steps: [],
  failureCode,
});

export const runWorkflow = (command: WorkflowRunCommand, limits: WorkflowValidationLimits): WorkflowRunRecord => {
  const parsedCommand = WorkflowRunCommandSchema.safeParse(command);
  if (!parsedCommand.success) return createInvalidWorkflowRunRecord(typeof command?.runId === 'string' ? command.runId : 'invalid', 'INVALID_RUN_ID');
  const parsedDefinition = WorkflowDefinitionSchema.safeParse(parsedCommand.data.definition);
  if (!parsedDefinition.success) return createInvalidWorkflowRunRecord(parsedCommand.data.runId, 'INVALID_DEFINITION');
  const definition = parsedDefinition.data;
  let record = createWorkflowRunRecord(parsedCommand.data.runId, definition);
  const validation = validateWorkflowDefinition(definition, CoreWorkflowNodeRegistry, limits);
  if (!validation.valid) {
    return failWorkflowRun(record, validation.issues.some((issue) => issue.code === 'INVALID_LIMITS') ? 'INVALID_LIMITS' : 'INVALID_DEFINITION');
  }
  record = transitionWorkflowRun(record, 'validated');
  const parsedInput = validateWorkflowInput(definition, parsedCommand.data.input);
  if (!parsedInput.ok) return failWorkflowRun(record, 'INVALID_INPUT');
  if (parsedCommand.data.stopRequested === true) return transitionWorkflowRun(record, 'cancelled');
  record = transitionWorkflowRun(record, 'running');
  const input = parsedInput.value;

  const nodesById = new Map(definition.nodes.map((node) => [node.id, node]));
  const outputs = new Map<string, unknown>();
  let current = definition.nodes.find((node) => node.type === 'trigger.manual');
  while (current !== undefined) {
    const step = executeCoreWorkflowStep(current, input, outputs);
    if (!step.ok) return failWorkflowRun(record, step.failureCode ?? 'INVALID_GRAPH', createFailedWorkflowStep(current, step.failureCode));
    let output = step.output;
    if (current.type === 'control.end') {
      const parsedOutput = validateWorkflowOutput(definition, output);
      if (!parsedOutput.ok) return failWorkflowRun(record, 'INVALID_RESULT', createFailedWorkflowStep(current, 'INVALID_RESULT'));
      output = parsedOutput.value;
    }
    const jsonOutput = jsonValueSchema.safeParse(output);
    if (!jsonOutput.success) return failWorkflowRun(record, 'INVALID_RESULT', createFailedWorkflowStep(current, 'INVALID_RESULT'));
    output = jsonOutput.data;
    const stepRecord: WorkflowStepRecord = {
      nodeId: current.id,
      nodeType: current.type,
      status: 'succeeded',
      ...(step.selectedPort === undefined ? {} : { selectedPort: step.selectedPort }),
      output: jsonOutput.data,
    };
    record = { ...record, steps: [...record.steps, stepRecord] };
    outputs.set(current.id, output);
    if (current.type === 'control.end') {
      return { ...transitionWorkflowRun(record, 'succeeded'), result: jsonOutput.data };
    }
    const outgoing = definition.edges.filter((edge) => edge.from === current?.id
      && (step.selectedPort === undefined || edge.fromPort === step.selectedPort));
    if (outgoing.length !== 1) return failWorkflowRun(record, 'INVALID_GRAPH', createFailedWorkflowStep(current, 'INVALID_GRAPH'));
    current = nodesById.get(outgoing[0]?.to ?? '');
    if (current === undefined) return failWorkflowRun(record, 'INVALID_GRAPH');
  }
  return failWorkflowRun(record, 'INVALID_GRAPH');
};
