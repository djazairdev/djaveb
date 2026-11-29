import { resolveWorkflowPath } from './paths.ts';
import type { WorkflowDefinition, WorkflowNode, WorkflowPortValueType } from './schema.ts';
import type { WorkflowNodeContract } from './validation.ts';

export type WorkflowPathValidationIssue = {
  code: 'INVALID_NODE_CONFIG' | 'INVALID_PATH';
  path: string;
  message: string;
};

export const validateWorkflowNodePaths = (
  node: WorkflowNode,
  nodeIndex: number,
  contract: WorkflowNodeContract,
  definition: WorkflowDefinition,
  outputSchemas: ReadonlyMap<string, Record<string, unknown>>,
  incomingNodes: ReadonlyMap<string, readonly string[]>,
): WorkflowPathValidationIssue[] => {
  const issues: WorkflowPathValidationIssue[] = [];
  const configuredPaths = contract.pathConfigKeys
    .filter((key) => Object.hasOwn(node.config, key))
    .map((key) => ({
      key,
      path: node.config[key],
      valueTypes: Array.isArray(contract.pathConfigValueTypes[key])
        ? contract.pathConfigValueTypes[key] as readonly WorkflowPortValueType[]
        : [contract.pathConfigValueTypes[key] as WorkflowPortValueType],
    }));
  try {
    configuredPaths.push(...(contract.resolvePathConfigs?.(node.config) ?? []));
  } catch {
    issues.push({
      code: 'INVALID_NODE_CONFIG',
      path: `nodes.${nodeIndex}.config`,
      message: 'Node path configuration resolution failed.',
    });
  }
  const ancestors = new Set<string>();
  const pending = [node.id];
  while (pending.length > 0) {
    const nodeId = pending.pop();
    if (nodeId === undefined) continue;
    for (const parentId of incomingNodes.get(nodeId) ?? []) {
      if (ancestors.has(parentId)) continue;
      ancestors.add(parentId);
      pending.push(parentId);
    }
  }
  for (const configuredPath of configuredPaths) {
    const { key, path, valueTypes } = configuredPath;
    const resolved = typeof path === 'string'
      ? resolveWorkflowPath(path, definition.inputSchema, outputSchemas)
      : { ok: false as const };
    const pathSource = typeof path === 'string' && path.startsWith('steps.') ? path.split('.')[1] : undefined;
    if (resolved.ok && valueTypes.includes(resolved.valueType)
      && (pathSource === undefined || ancestors.has(pathSource))) continue;
    issues.push({
      code: 'INVALID_PATH',
      path: `nodes.${nodeIndex}.config.${key}`,
      message: 'Path references must resolve to the declared value type in workflow input or node output.',
    });
  }
  return issues;
};
