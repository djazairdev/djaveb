import type { WorkflowPortValueType } from './schema.ts';

export const readWorkflowPath = (
  path: string,
  input: unknown,
  stepOutputs: ReadonlyMap<string, unknown>,
): { ok: true; value: unknown } | { ok: false } => {
  const segments = path.split('.');
  let value: unknown;
  if (segments[0] === 'input') value = input;
  else if (segments[0] === 'steps' && segments[2] === 'output') value = stepOutputs.get(segments[1] ?? '');
  else return { ok: false };
  const properties = segments[0] === 'input' ? segments.slice(1) : segments.slice(3);
  for (const property of properties) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, property)) return { ok: false };
    value = (value as Record<string, unknown>)[property];
  }
  return { ok: true, value };
};

const schemaType = (schema: Record<string, unknown>): WorkflowPortValueType | undefined => {
  const type = schema.type;
  if (typeof type !== 'string') return undefined;
  switch (type) {
    case 'string':
    case 'number':
    case 'boolean':
    case 'object':
    case 'array':
    case 'null':
      return type;
    case 'integer':
      return 'number';
    default:
      return undefined;
  }
};

export const resolveWorkflowPath = (
  path: string,
  inputSchema: Record<string, unknown>,
  nodeOutputSchemas: ReadonlyMap<string, Record<string, unknown>>,
): { ok: true; valueType: WorkflowPortValueType } | { ok: false } => {
  const segments = path.split('.');
  let schema: Record<string, unknown>;
  let propertiesStart: number;
  if (segments[0] === 'input' && segments.length >= 2) {
    schema = inputSchema;
    propertiesStart = 1;
  } else if (segments[0] === 'steps' && segments[2] === 'output' && segments.length >= 4) {
    const output = nodeOutputSchemas.get(segments[1] ?? '');
    if (output === undefined) return { ok: false };
    schema = output;
    propertiesStart = 3;
  } else {
    return { ok: false };
  }
  for (const segment of segments.slice(propertiesStart)) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(segment)) return { ok: false };
    if (Array.isArray(schema.anyOf) || Array.isArray(schema.oneOf)) {
      const branches = Array.isArray(schema.anyOf) ? schema.anyOf : schema.oneOf;
      if (!Array.isArray(branches) || branches.length === 0) return { ok: false };
      const resolved = branches.map((branch) => {
        if (typeof branch !== 'object' || branch === null || Array.isArray(branch)) return undefined;
        const branchSchema = branch as Record<string, unknown>;
        const properties = branchSchema.properties;
        const required = branchSchema.required;
        if (schemaType(branchSchema) !== 'object' || typeof properties !== 'object' || properties === null
          || Array.isArray(properties) || !Array.isArray(required) || !required.includes(segment)
          || !Object.hasOwn(properties, segment)) return undefined;
        const property = (properties as Record<string, unknown>)[segment];
        return typeof property === 'object' && property !== null && !Array.isArray(property)
          ? property as Record<string, unknown>
          : undefined;
      });
      if (resolved.some((branch) => branch === undefined)) return { ok: false };
      const types = resolved.map((branch) => branch === undefined ? undefined : schemaType(branch));
      if (types.some((type) => type === undefined) || new Set(types).size !== 1) return { ok: false };
      schema = resolved[0] ?? {};
      continue;
    }
    const properties = schema.properties;
    const required = schema.required;
    if (schemaType(schema) !== 'object' || typeof properties !== 'object' || properties === null
      || Array.isArray(properties) || !Array.isArray(required) || !required.includes(segment)
      || !Object.hasOwn(properties, segment)) return { ok: false };
    const property = (properties as Record<string, unknown>)[segment];
    if (typeof property !== 'object' || property === null || Array.isArray(property)) return { ok: false };
    schema = property as Record<string, unknown>;
  }
  const valueType = schemaType(schema);
  return valueType === undefined ? { ok: false } : { ok: true, valueType };
};
