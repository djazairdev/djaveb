import { z } from 'zod';
import {
  SupportedWorkflowSchemaVersion,
  WorkflowDefinitionSchema,
  type WorkflowDefinition,
  type WorkflowNode,
  type WorkflowPort,
  type WorkflowPortValueType,
} from './schema.ts';
import { validWorkflowValidationLimits, type WorkflowValidationLimits } from './limits.ts';
import { validateWorkflowNodePaths } from './path-validation.ts';

export type { WorkflowValidationLimits } from './limits.ts';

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
  pathConfigValueTypes: Readonly<Record<string, WorkflowPortValueType | readonly WorkflowPortValueType[]>>;
  resourceUsage: { aiCalls: number; calls: number };
  hasSideEffects?: boolean;
  resolvePathConfigs?: (config: Record<string, unknown>) => readonly {
    key: string;
    path: string;
    valueTypes: readonly WorkflowPortValueType[];
  }[];
  resolveOutputSchema?: (config: Record<string, unknown>) => Record<string, unknown>;
  parseOutput?: (value: unknown) => { success: boolean; data?: unknown };
  resolvePorts?: (config: Record<string, unknown>) => {
    inputs: readonly WorkflowPort[];
    outputs: readonly WorkflowPort[];
    mutuallyExclusiveOutputPorts: readonly string[];
  };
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

export const validateWorkflowDefinition = (
  value: unknown,
  registry: WorkflowNodeRegistry,
  limits: WorkflowValidationLimits,
): WorkflowValidationResult => {
  const issues: WorkflowIssue[] = [];
  const addIssue = (code: WorkflowIssueCode, path: string, message: string): void => {
    issues.push({ code, path, message });
  };
  if (!validWorkflowValidationLimits(limits)) {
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
  const portsByNode = new Map<string, {
    inputs: readonly WorkflowPort[];
    outputs: readonly WorkflowPort[];
    mutuallyExclusiveOutputPorts: readonly string[];
  }>();
  for (const [index, node] of definition.nodes.entries()) {
    if (nodesById.has(node.id)) addIssue('DUPLICATE_NODE', `nodes.${index}.id`, 'Node ids must be unique.');
    nodesById.set(node.id, node);
    const contract = contracts.get(registryKey(node.type, node.version));
    if (contract === undefined) {
      addIssue('UNKNOWN_NODE', `nodes.${index}.type`, 'The node type and version are not registered.');
      continue;
    }
    contractsByNode.set(node.id, contract);
    const parsedConfig = contract.configSchema.safeParse(node.config);
    if (!parsedConfig.success) {
      addIssue('INVALID_NODE_CONFIG', `nodes.${index}.config`, 'Node configuration failed its registered schema.');
    }
    let ports = {
      inputs: contract.inputs,
      outputs: contract.outputs,
      mutuallyExclusiveOutputPorts: contract.mutuallyExclusiveOutputPorts,
    };
    if (parsedConfig.success && contract.resolvePorts !== undefined) {
      try {
        ports = contract.resolvePorts(node.config);
      } catch {
        addIssue('INVALID_NODE_CONFIG', `nodes.${index}.config`, 'Node port resolution failed.');
      }
    }
    portsByNode.set(node.id, ports);
    if (!portListMatches(node.inputs, ports.inputs) || !portListMatches(node.outputs, ports.outputs)) {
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
    const sourcePort = (portsByNode.get(edge.from)?.outputs ?? source.outputs).find((port) => port.id === edge.fromPort);
    const targetPort = (portsByNode.get(edge.to)?.inputs ?? target.inputs).find((port) => port.id === edge.toPort);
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
      const allowedPorts = portsByNode.get(nodeId)?.mutuallyExclusiveOutputPorts ?? [];
      if (new Set(ports).size !== ports.length || ports.some((port) => !allowedPorts.includes(port))) {
        addIssue('UNSUPPORTED_FAN_OUT', `nodes.${nodeId}`, 'Multiple outgoing edges require distinct registered mutually exclusive branch ports.');
      }
    }
  }
  for (const [nodeId, ports] of portsByNode) {
    if (ports.mutuallyExclusiveOutputPorts.length === 0) continue;
    const connectedPorts = outgoingPorts.get(nodeId) ?? [];
    if (ports.mutuallyExclusiveOutputPorts.some((port) => !connectedPorts.includes(port))) {
      addIssue('UNSUPPORTED_FAN_OUT', `nodes.${nodeId}`, 'Every mutually exclusive branch must connect to exactly one path.');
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
  for (const [nodeId, contract] of contractsByNode) {
    const node = nodesById.get(nodeId);
    if (node === undefined) continue;
    try {
      outputSchemas.set(nodeId, contract.resolveOutputSchema?.(node.config) ?? contract.outputSchema);
    } catch {
      outputSchemas.set(nodeId, contract.outputSchema);
      addIssue('INVALID_NODE_CONFIG', `nodes.${nodeId}.config`, 'Node output schema resolution failed.');
    }
  }
  let aiCalls = 0;
  let calls = 0;
  for (const [index, node] of definition.nodes.entries()) {
    const contract = contractsByNode.get(node.id);
    if (contract === undefined) continue;
    aiCalls += contract.resourceUsage.aiCalls;
    calls += contract.resourceUsage.calls;
    issues.push(...validateWorkflowNodePaths(node, index, contract, definition, outputSchemas, incomingNodes));
  }
  if (aiCalls > limits.maxAiCalls || calls > definition.policy.maxCalls) {
    addIssue('LIMIT_EXCEEDED', 'nodes', 'Registered node resource use exceeds workflow limits.');
  }
  return issues.length === 0 ? { valid: true, definition } : { valid: false, issues };
};
