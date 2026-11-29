import { z } from 'zod';
import {
  SupportedWorkflowSchemaVersion,
  WorkflowDefinitionSchema,
  type WorkflowDefinition,
  type WorkflowNode,
  type WorkflowPort,
  type WorkflowPortValueType,
} from './schema.ts';
import { resolveWorkflowPath } from './paths.ts';

export type WorkflowValidationLimits = {
  maxNodes: number;
  maxEdges: number;
  maxAiCalls: number;
  maxCalls: number;
  maxCallDurationSeconds: number;
  maxRunLifetimeSeconds: number;
};

export type WorkflowNodeContract = {
  type: string;
  version: number;
  isTrigger: boolean;
  isTerminal: boolean;
  configSchema: { safeParse: (value: unknown) => { success: boolean } };
  inputs: readonly WorkflowPort[];
  outputs: readonly WorkflowPort[];
  mutuallyExclusiveOutputPorts: readonly string[];
  outputSchema: Record<string, unknown>;
  pathConfigKeys: readonly string[];
  pathConfigValueTypes: Readonly<Record<string, WorkflowPortValueType>>;
  resourceUsage: { aiCalls: number; calls: number };
};

export type WorkflowNodeRegistry = readonly WorkflowNodeContract[];

export type WorkflowIssueCode =
  | 'INVALID_DEFINITION'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'INVALID_LIMITS'
  | 'INVALID_JSON_SCHEMA'
  | 'LIMIT_EXCEEDED'
  | 'DUPLICATE_NODE'
  | 'UNKNOWN_NODE'
  | 'INVALID_NODE_CONFIG'
  | 'PORT_MISMATCH'
  | 'DUPLICATE_EDGE'
  | 'DANGLING_EDGE'
  | 'INCOMPATIBLE_PORTS'
  | 'UNSUPPORTED_FAN_OUT'
  | 'INVALID_ROOT_COUNT'
  | 'INVALID_TERMINAL_COUNT'
  | 'AMBIGUOUS_JOIN'
  | 'CYCLE'
  | 'UNREACHABLE_NODE'
  | 'INVALID_PATH';

export type WorkflowIssue = { code: WorkflowIssueCode; path: string; message: string };
export type WorkflowValidationResult =
  | { valid: true; definition: WorkflowDefinition }
  | { valid: false; issues: WorkflowIssue[] };

const registryKey = (type: string, version: number): string => `${type}@${version}`;
const portListMatches = (declared: readonly WorkflowPort[], expected: readonly WorkflowPort[]): boolean => {
  const normalize = (ports: readonly WorkflowPort[]): string[] => ports
    .map((port) => `${port.id}:${port.valueType}`)
    .sort();
  return JSON.stringify(normalize(declared)) === JSON.stringify(normalize(expected));
};

const validationLimitKeys = [
  'maxNodes',
  'maxEdges',
  'maxAiCalls',
  'maxCalls',
  'maxCallDurationSeconds',
  'maxRunLifetimeSeconds',
] as const;

const validLimits = (value: unknown): value is WorkflowValidationLimits => {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== validationLimitKeys.length || validationLimitKeys.some((key) => !Object.hasOwn(value, key))) {
      return false;
    }
    return validationLimitKeys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor !== undefined && 'value' in descriptor
        && Number.isSafeInteger(descriptor.value) && descriptor.value > 0;
    });
  } catch {
    return false;
  }
};

export const validateWorkflowDefinition = (
  value: unknown,
  registry: WorkflowNodeRegistry,
  limits: WorkflowValidationLimits,
): WorkflowValidationResult => {
  const issues: WorkflowIssue[] = [];
  const addIssue = (code: WorkflowIssueCode, path: string, message: string): void => {
    issues.push({ code, path, message });
  };
  if (!validLimits(limits)) {
    addIssue('INVALID_LIMITS', 'limits', 'All validation limits must be positive safe integers.');
    return { valid: false, issues };
  }
  if (typeof value === 'object' && value !== null && 'schemaVersion' in value
    && (value as { schemaVersion?: unknown }).schemaVersion !== SupportedWorkflowSchemaVersion) {
    addIssue('UNSUPPORTED_SCHEMA_VERSION', 'schemaVersion', 'The workflow schema version is not supported.');
    return { valid: false, issues };
  }
  const parsed = WorkflowDefinitionSchema.safeParse(value);
  if (!parsed.success) {
    addIssue('INVALID_DEFINITION', 'definition', 'The workflow definition does not match its versioned schema.');
    return { valid: false, issues };
  }
  const definition = parsed.data;
  for (const [name, schema] of Object.entries({ inputSchema: definition.inputSchema, outputSchema: definition.outputSchema })) {
    if (schema.type !== 'object') {
      addIssue('INVALID_JSON_SCHEMA', name, 'Input and output contracts must be supported JSON object schemas.');
      continue;
    }
    try {
      z.fromJSONSchema(schema);
    } catch {
      addIssue('INVALID_JSON_SCHEMA', name, 'Input and output contracts must be supported JSON object schemas.');
    }
  }
  if (definition.nodes.length > limits.maxNodes) addIssue('LIMIT_EXCEEDED', 'nodes', 'The workflow exceeds the node limit.');
  if (definition.edges.length > limits.maxEdges) addIssue('LIMIT_EXCEEDED', 'edges', 'The workflow exceeds the edge limit.');
  if (definition.policy.maxCalls > limits.maxCalls
    || definition.policy.maxCallDurationSeconds > limits.maxCallDurationSeconds
    || definition.policy.maxRunLifetimeSeconds > limits.maxRunLifetimeSeconds) {
    addIssue('LIMIT_EXCEEDED', 'policy', 'The workflow policy exceeds the supplied execution limits.');
  }

  const contracts = new Map(registry.map((contract) => [registryKey(contract.type, contract.version), contract]));
  const nodesById = new Map<string, WorkflowNode>();
  const contractsByNode = new Map<string, WorkflowNodeContract>();
  for (const [index, node] of definition.nodes.entries()) {
    if (nodesById.has(node.id)) addIssue('DUPLICATE_NODE', `nodes.${index}.id`, 'Node ids must be unique.');
    nodesById.set(node.id, node);
    const contract = contracts.get(registryKey(node.type, node.version));
    if (contract === undefined) {
      addIssue('UNKNOWN_NODE', `nodes.${index}.type`, 'The node type and version are not registered.');
      continue;
    }
    contractsByNode.set(node.id, contract);
    if (!contract.configSchema.safeParse(node.config).success) {
      addIssue('INVALID_NODE_CONFIG', `nodes.${index}.config`, 'Node configuration failed its registered schema.');
    }
    if (!portListMatches(node.inputs, contract.inputs) || !portListMatches(node.outputs, contract.outputs)) {
      addIssue('PORT_MISMATCH', `nodes.${index}.ports`, 'Declared ports do not match the registered node contract.');
    }
  }

  const outgoing = new Map<string, string[]>();
  const outgoingPorts = new Map<string, string[]>();
  const incomingNodes = new Map<string, string[]>();
  const incoming = new Map<string, number>();
  const seenEdges = new Set<string>();
  for (const [index, edge] of definition.edges.entries()) {
    const edgeKey = `${edge.from}:${edge.fromPort}>${edge.to}:${edge.toPort}`;
    if (seenEdges.has(edgeKey)) addIssue('DUPLICATE_EDGE', `edges.${index}`, 'Duplicate edges are not allowed.');
    seenEdges.add(edgeKey);
    const source = nodesById.get(edge.from);
    const target = nodesById.get(edge.to);
    if (source === undefined || target === undefined) {
      addIssue('DANGLING_EDGE', `edges.${index}`, 'Every edge must reference existing nodes.');
      continue;
    }
    const sourcePort = source.outputs.find((port) => port.id === edge.fromPort);
    const targetPort = target.inputs.find((port) => port.id === edge.toPort);
    if (sourcePort === undefined || targetPort === undefined) {
      addIssue('DANGLING_EDGE', `edges.${index}`, 'Every edge must reference existing ports.');
    } else if (sourcePort.valueType !== targetPort.valueType) {
      addIssue('INCOMPATIBLE_PORTS', `edges.${index}`, 'Connected ports must have the same value type.');
    }
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);
    outgoingPorts.set(edge.from, [...(outgoingPorts.get(edge.from) ?? []), edge.fromPort]);
    incomingNodes.set(edge.to, [...(incomingNodes.get(edge.to) ?? []), edge.from]);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }

  const roots = definition.nodes.filter((node) => contractsByNode.get(node.id)?.isTrigger === true);
  const terminals = definition.nodes.filter((node) => contractsByNode.get(node.id)?.isTerminal === true);
  if (roots.length !== 1 || (incoming.get(roots[0]?.id ?? '') ?? 0) !== 0) {
    addIssue('INVALID_ROOT_COUNT', 'nodes', 'A workflow must have exactly one unconnected trigger.');
  }
  if (terminals.length === 0 || terminals.some((node) => (outgoing.get(node.id) ?? []).length > 0)) {
    addIssue('INVALID_TERMINAL_COUNT', 'nodes', 'A workflow needs a terminal node with no outgoing edges.');
  }
  if (definition.nodes.some((node) => contractsByNode.get(node.id)?.isTerminal !== true
    && (outgoing.get(node.id) ?? []).length === 0)) {
    addIssue('INVALID_TERMINAL_COUNT', 'nodes', 'Every reachable path must finish at a registered terminal node.');
  }
  for (const [nodeId, count] of incoming) {
    if (count > 1) addIssue('AMBIGUOUS_JOIN', `nodes.${nodeId}`, 'Multiple incoming edges require explicit join semantics.');
  }
  for (const [nodeId, ports] of outgoingPorts) {
    if (ports.length > 1) {
      const allowedPorts = contractsByNode.get(nodeId)?.mutuallyExclusiveOutputPorts ?? [];
      if (new Set(ports).size !== ports.length || ports.some((port) => !allowedPorts.includes(port))) {
        addIssue('UNSUPPORTED_FAN_OUT', `nodes.${nodeId}`, 'Multiple outgoing edges require distinct registered mutually exclusive branch ports.');
      }
    }
  }

  const reachable = new Set<string>();
  const pending = roots.map((root) => root.id);
  while (pending.length > 0) {
    const nodeId = pending.pop();
    if (nodeId === undefined || reachable.has(nodeId)) continue;
    reachable.add(nodeId);
    pending.push(...(outgoing.get(nodeId) ?? []));
  }
  for (const node of definition.nodes) {
    if (!reachable.has(node.id)) addIssue('UNREACHABLE_NODE', `nodes.${node.id}`, 'Every node must be reachable from the trigger.');
  }
  const cycleIndegree = new Map(definition.nodes.map((node) => [node.id, incoming.get(node.id) ?? 0]));
  const acyclicQueue = [...cycleIndegree].filter(([, count]) => count === 0).map(([nodeId]) => nodeId);
  let processedNodes = 0;
  while (acyclicQueue.length > 0) {
    const nodeId = acyclicQueue.pop();
    if (nodeId === undefined) continue;
    processedNodes += 1;
    for (const target of outgoing.get(nodeId) ?? []) {
      const remaining = (cycleIndegree.get(target) ?? 0) - 1;
      cycleIndegree.set(target, remaining);
      if (remaining === 0) acyclicQueue.push(target);
    }
  }
  if (processedNodes < cycleIndegree.size) addIssue('CYCLE', 'edges', 'Workflow graphs must be acyclic.');

  const outputSchemas = new Map<string, Record<string, unknown>>();
  for (const [nodeId, contract] of contractsByNode) outputSchemas.set(nodeId, contract.outputSchema);
  let aiCalls = 0;
  let calls = 0;
  for (const [index, node] of definition.nodes.entries()) {
    const contract = contractsByNode.get(node.id);
    if (contract === undefined) continue;
    aiCalls += contract.resourceUsage.aiCalls;
    calls += contract.resourceUsage.calls;
    for (const key of contract.pathConfigKeys) {
      const path = node.config[key];
      const resolved = typeof path === 'string'
        ? resolveWorkflowPath(path, definition.inputSchema, outputSchemas)
        : { ok: false as const };
      const pathSource = typeof path === 'string' && path.startsWith('steps.') ? path.split('.')[1] : undefined;
      const ancestors = new Set<string>();
      const ancestorPending = [node.id];
      while (ancestorPending.length > 0) {
        const nodeId = ancestorPending.pop();
        if (nodeId === undefined) continue;
        for (const parentId of incomingNodes.get(nodeId) ?? []) {
          if (!ancestors.has(parentId)) {
            ancestors.add(parentId);
            ancestorPending.push(parentId);
          }
        }
      }
      if (!resolved.ok || resolved.valueType !== contract.pathConfigValueTypes[key]
        || (pathSource !== undefined && !ancestors.has(pathSource))) {
        addIssue('INVALID_PATH', `nodes.${index}.config.${key}`, 'Path references must resolve to the declared value type in workflow input or node output.');
      }
    }
  }
  if (aiCalls > limits.maxAiCalls || calls > definition.policy.maxCalls) {
    addIssue('LIMIT_EXCEEDED', 'nodes', 'Registered node resource use exceeds workflow limits.');
  }
  return issues.length === 0 ? { valid: true, definition } : { valid: false, issues };
};
