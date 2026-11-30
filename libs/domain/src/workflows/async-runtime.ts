import { z } from 'zod';
import { WorkflowDefinitionSchema, type WorkflowDefinition, type WorkflowNode } from './schema.ts';
import { WorkflowRecordNodeRegistry } from './record-contracts.ts';
import { VoiceCallTemplateContract } from './voice-call-contract.ts';
import { StructuredExtractionNodeRegistry } from './extraction.ts';
import { CoreWorkflowNodeRegistry } from './runtime-contracts.ts';
import {
  createFailedWorkflowStep,
  createInvalidWorkflowRunRecord,
  createWorkflowRunRecord,
  executeCoreWorkflowStep,
  failWorkflowRun,
  markWorkflowRunUncertain,
  transitionWorkflowRun,
  validateWorkflowInput,
  validateWorkflowOutput,
  WorkflowRunCommandSchema,
  type WorkflowRunCommand,
  type WorkflowRunFailureCode,
  type WorkflowRunRecord,
  type WorkflowStepRecord,
} from './runtime.ts';
import { validateWorkflowDefinition, type WorkflowValidationLimits, type WorkflowNodeContract } from './validation.ts';

const jsonValueSchema = z.json();
const asyncRegistry = [
  ...CoreWorkflowNodeRegistry,
  ...WorkflowRecordNodeRegistry,
  ...StructuredExtractionNodeRegistry,
  VoiceCallTemplateContract,
];

export type AsyncWorkflowExecutionContext = {
  runId: string;
  workflowId: string;
  workflowVersion: number;
  nodeId: string;
  nodeType: string;
  node: WorkflowNode;
  input: unknown;
  stepOutputs: ReadonlyMap<string, unknown>;
};

export type AsyncWorkflowExecutor = {
  timeoutMs: number;
  execute: (context: AsyncWorkflowExecutionContext, signal: AbortSignal) => Promise<unknown>;
};

export type AsyncWorkflowExecutors = Readonly<Record<string, AsyncWorkflowExecutor>>;

const executorKey = (node: WorkflowNode): string => `${node.type}@${node.version}`;

const contractByNode = (node: WorkflowNode): WorkflowNodeContract | undefined =>
  asyncRegistry.find((contract) => contract.type === node.type && contract.version === node.version);

const executeBounded = async (
  executor: AsyncWorkflowExecutor,
  context: AsyncWorkflowExecutionContext,
  hasSideEffects: boolean,
  parentSignal?: AbortSignal,
): Promise<
  | { ok: true; value: unknown }
  | { ok: false; failureCode: 'EXECUTOR_TIMEOUT' | 'EXECUTOR_FAILED' | 'EXECUTOR_CANCELLED'; operationStarted: boolean }
> => {
  if (!Number.isSafeInteger(executor.timeoutMs) || executor.timeoutMs < 1 || executor.timeoutMs > 30_000) {
    return { ok: false, failureCode: 'EXECUTOR_FAILED', operationStarted: false };
  }
  if (parentSignal?.aborted) return { ok: false, failureCode: 'EXECUTOR_CANCELLED', operationStarted: false };
  const controller = new AbortController();
  let abortReject: ((reason: Error) => void) | undefined;
  let abortListener: (() => void) | undefined;
  const cancellation = parentSignal === undefined || hasSideEffects ? undefined : new Promise<never>((_resolve, reject) => {
    abortReject = reject;
  });
  if (parentSignal !== undefined) {
    abortListener = () => {
      controller.abort(parentSignal.reason);
      abortReject?.(new Error('executor_cancelled'));
    };
    parentSignal.addEventListener('abort', abortListener, { once: true });
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort('executor_timeout');
      reject(new Error('executor_timeout'));
    }, executor.timeoutMs);
  });
  try {
    const work = executor.execute(context, controller.signal);
    const value = await Promise.race(cancellation === undefined ? [work, timeout] : [work, timeout, cancellation]);
    return { ok: true, value };
  } catch (error) {
    if (parentSignal?.aborted) return { ok: false, failureCode: 'EXECUTOR_CANCELLED', operationStarted: true };
    if (timedOut) return { ok: false, failureCode: 'EXECUTOR_TIMEOUT', operationStarted: true };
    return {
      ok: false,
      failureCode: error instanceof Error && error.message === 'executor_timeout' ? 'EXECUTOR_TIMEOUT' : 'EXECUTOR_FAILED',
      operationStarted: true,
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (abortListener !== undefined) parentSignal?.removeEventListener('abort', abortListener);
  }
};

const validateNodeOutput = (node: WorkflowNode, output: unknown): { ok: true; value: unknown } | { ok: false } => {
  const contract = contractByNode(node);
  if (contract === undefined) return { ok: false };
  try {
    if (contract.parseOutput !== undefined) {
      const parsed = contract.parseOutput(output);
      return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
    }
    const outputSchema = contract.resolveOutputSchema?.(node.config) ?? contract.outputSchema;
    const parsed = z.fromJSONSchema(outputSchema).safeParse(output);
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
};

const matchesVoiceCallIdentity = (node: WorkflowNode, runId: string, output: unknown): boolean => {
  if (node.type !== 'voice.call') return true;
  if (typeof output !== 'object' || output === null || Array.isArray(output)) return false;
  const result = output as Record<string, unknown>;
  return result.runId === runId
    && result.templateId === node.config.templateId
    && result.templateVersion === node.config.templateVersion;
};

const nextNode = (
  definition: WorkflowDefinition,
  current: WorkflowNode,
  selectedPort?: string,
): WorkflowNode | undefined => {
  const outgoing = definition.edges.filter((edge) => edge.from === current.id
    && (selectedPort === undefined || edge.fromPort === selectedPort));
  if (outgoing.length !== 1) return undefined;
  const destination = outgoing[0]?.to;
  return definition.nodes.find((node) => node.id === destination);
};

export const runWorkflowAsync = async (
  command: WorkflowRunCommand,
  limits: WorkflowValidationLimits,
  executors: AsyncWorkflowExecutors,
  signal?: AbortSignal,
): Promise<WorkflowRunRecord> => {
  const parsedCommand = WorkflowRunCommandSchema.safeParse(command);
  if (!parsedCommand.success) {
    return createInvalidWorkflowRunRecord(typeof command?.runId === 'string' ? command.runId : 'invalid', 'INVALID_RUN_ID');
  }
  const parsedDefinition = WorkflowDefinitionSchema.safeParse(parsedCommand.data.definition);
  if (!parsedDefinition.success) return createInvalidWorkflowRunRecord(parsedCommand.data.runId, 'INVALID_DEFINITION');
  const definition = parsedDefinition.data;
  let record = createWorkflowRunRecord(parsedCommand.data.runId, definition);
  const validation = validateWorkflowDefinition(definition, asyncRegistry, limits);
  if (!validation.valid) {
    return failWorkflowRun(record, validation.issues.some((issue) => issue.code === 'INVALID_LIMITS') ? 'INVALID_LIMITS' : 'INVALID_DEFINITION');
  }
  record = transitionWorkflowRun(record, 'validated');
  const parsedInput = validateWorkflowInput(definition, parsedCommand.data.input);
  if (!parsedInput.ok) return failWorkflowRun(record, 'INVALID_INPUT');
  if (parsedCommand.data.stopRequested === true || signal?.aborted) return transitionWorkflowRun(record, 'cancelled');
  record = transitionWorkflowRun(record, 'running');

  const outputs = new Map<string, unknown>();
  let current = definition.nodes.find((node) => node.type === 'trigger.manual');
  while (current !== undefined) {
    const isCoreNode = CoreWorkflowNodeRegistry.some((contract) => contract.type === current?.type && contract.version === current.version);
    if (!isCoreNode && signal?.aborted) return transitionWorkflowRun(record, 'cancelled');
    let result: { ok: true; output: unknown; selectedPort?: string } | { ok: false; failureCode: WorkflowStepRecord['failureCode'] };
    if (isCoreNode) {
      result = executeCoreWorkflowStep(current, parsedInput.value, outputs);
    } else {
      const executor = executors[executorKey(current)];
      if (executor === undefined) {
        return failWorkflowRun(record, 'EXECUTOR_MISSING', createFailedWorkflowStep(current, 'EXECUTOR_MISSING'));
      }
      const execution = await executeBounded(executor, {
        runId: record.runId,
        workflowId: definition.workflowId,
        workflowVersion: definition.workflowVersion,
        nodeId: current.id,
        nodeType: current.type,
        node: current,
        input: parsedInput.value,
        stepOutputs: outputs,
      }, contractByNode(current)?.hasSideEffects === true, signal);
      if (!execution.ok) {
        const contract = contractByNode(current);
        if (execution.operationStarted && contract?.hasSideEffects === true) return markWorkflowRunUncertain(record, current);
        if (execution.failureCode === 'EXECUTOR_CANCELLED') return transitionWorkflowRun(record, 'cancelled');
        return failWorkflowRun(record, execution.failureCode, createFailedWorkflowStep(current, execution.failureCode));
      }
      const validOutput = validateNodeOutput(current, execution.value);
      if ((!validOutput.ok || !matchesVoiceCallIdentity(current, record.runId, validOutput.value))
        && contractByNode(current)?.hasSideEffects === true) {
        return markWorkflowRunUncertain(record, current);
      }
      result = validOutput.ok ? { ok: true, output: validOutput.value } : { ok: false, failureCode: 'INVALID_RESULT' };
    }
    if (!result.ok) {
      const failureCode = (result.failureCode ?? 'INVALID_GRAPH') as WorkflowRunFailureCode;
      return failWorkflowRun(record, failureCode, createFailedWorkflowStep(current, result.failureCode));
    }
    let output = result.output;
    if (current.type === 'control.end') {
      const parsedOutput = validateWorkflowOutput(definition, output);
      if (!parsedOutput.ok) return failWorkflowRun(record, 'INVALID_RESULT', createFailedWorkflowStep(current, 'INVALID_RESULT'));
      output = parsedOutput.value;
    }
    const jsonOutput = jsonValueSchema.safeParse(output);
    if (!jsonOutput.success) return failWorkflowRun(record, 'INVALID_RESULT', createFailedWorkflowStep(current, 'INVALID_RESULT'));
    const step: WorkflowStepRecord = {
      nodeId: current.id,
      nodeType: current.type,
      status: 'succeeded',
      ...(result.selectedPort === undefined ? {} : { selectedPort: result.selectedPort }),
      output: jsonOutput.data,
    };
    record = { ...record, steps: [...record.steps, step] };
    outputs.set(current.id, jsonOutput.data);
    if (current.type === 'control.end') return { ...transitionWorkflowRun(record, 'succeeded'), result: jsonOutput.data };
    const next = nextNode(definition, current, result.selectedPort);
    if (next === undefined) return failWorkflowRun(record, 'INVALID_GRAPH', createFailedWorkflowStep(current, 'INVALID_GRAPH'));
    current = next;
  }
  return failWorkflowRun(record, 'INVALID_GRAPH');
};
