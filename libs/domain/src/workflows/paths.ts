import type { WorkflowPortValueType } from './schema.ts';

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
