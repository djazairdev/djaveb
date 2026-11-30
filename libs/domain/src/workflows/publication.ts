import { validateWorkflowDefinition, type WorkflowNodeRegistry, type WorkflowValidationLimits } from './validation.ts';
import { WorkflowDefinitionSchema, type WorkflowDefinition } from './schema.ts';

export type PublishedWorkflowSnapshot = {
  workflowId: string;
  workflowVersion: number;
  digest: string;
  definition: WorkflowDefinition;
};

export type WorkflowPublicationResult =
  | { ok: true; snapshot: PublishedWorkflowSnapshot }
  | { ok: false; issues: import('./validation.ts').WorkflowIssue[] };

const compareCodePointStrings = (left: string, right: string): number => {
  const leftCodePoints = Array.from(left, (character) => character.codePointAt(0) ?? 0);
  const rightCodePoints = Array.from(right, (character) => character.codePointAt(0) ?? 0);
  const sharedLength = Math.min(leftCodePoints.length, rightCodePoints.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const leftCodePoint = leftCodePoints[index] ?? 0;
    const rightCodePoint = rightCodePoints[index] ?? 0;
    if (leftCodePoint !== rightCodePoint) return leftCodePoint - rightCodePoint;
  }
  return leftCodePoints.length - rightCodePoints.length;
};

const canonicalValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value)
    .sort(([left], [right]) => compareCodePointStrings(left, right))
    .map(([key, child]) => [key, canonicalValue(child)]));
};

export const canonicalWorkflowJson = (definition: WorkflowDefinition): string => {
  const canonical = {
    ...definition,
    nodes: definition.nodes.map((node) => ({
      ...node,
      inputs: [...node.inputs].sort((left, right) =>
        left.id < right.id ? -1 : left.id > right.id ? 1 : left.valueType < right.valueType ? -1 : left.valueType > right.valueType ? 1 : 0),
      outputs: [...node.outputs].sort((left, right) =>
        left.id < right.id ? -1 : left.id > right.id ? 1 : left.valueType < right.valueType ? -1 : left.valueType > right.valueType ? 1 : 0),
    })).sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    edges: [...definition.edges].sort((left, right) =>
      `${left.from}\u0000${left.fromPort}\u0000${left.to}\u0000${left.toPort}` < `${right.from}\u0000${right.fromPort}\u0000${right.to}\u0000${right.toPort}`
        ? -1
        : `${left.from}\u0000${left.fromPort}\u0000${left.to}\u0000${left.toPort}` > `${right.from}\u0000${right.fromPort}\u0000${right.to}\u0000${right.toPort}` ? 1 : 0),
  };
  return JSON.stringify(canonicalValue(canonical));
};

const deepFreeze = <T>(value: T): T => {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
};

export const publishWorkflow = async (
  value: unknown,
  registry: WorkflowNodeRegistry,
  limits: WorkflowValidationLimits,
): Promise<WorkflowPublicationResult> => {
  const validation = validateWorkflowDefinition(value, registry, limits);
  if (!validation.valid) return { ok: false, issues: validation.issues };
  const canonicalJson = canonicalWorkflowJson(validation.definition);
  const digestBytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson));
  const digestHex = Array.from(new Uint8Array(digestBytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const definition = deepFreeze(WorkflowDefinitionSchema.parse(JSON.parse(canonicalJson)));
  return {
    ok: true,
    snapshot: Object.freeze({
      workflowId: definition.workflowId,
      workflowVersion: definition.workflowVersion,
      digest: `sha256:v1:${digestHex}`,
      definition,
    }),
  };
};
