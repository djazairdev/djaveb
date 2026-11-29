import { z } from 'zod';

export const WorkflowPortValueTypeSchema = z.enum([
  'string',
  'number',
  'boolean',
  'object',
  'array',
  'null',
]);

export const WorkflowPortSchema = z.object({
  id: z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,63}$/),
  valueType: WorkflowPortValueTypeSchema,
}).strict();

export const WorkflowNodeSchema = z.object({
  id: z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,63}$/),
  type: z.string().regex(/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_]*)+$/),
  version: z.number().int().positive(),
  config: z.record(z.string(), z.json()),
  inputs: z.array(WorkflowPortSchema),
  outputs: z.array(WorkflowPortSchema),
}).strict();

export const WorkflowEdgeSchema = z.object({
  from: z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,63}$/),
  fromPort: z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,63}$/),
  to: z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,63}$/),
  toPort: z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,63}$/),
}).strict();

export const WorkflowExecutionPolicySchema = z.object({
  mode: z.literal('explicit_demo'),
  maxCalls: z.number().int().positive(),
  maxCallDurationSeconds: z.number().int().positive(),
  maxRunLifetimeSeconds: z.number().int().positive(),
}).strict();

export const WorkflowDefinitionSchema = z.object({
  schemaVersion: z.literal(1),
  workflowId: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  workflowVersion: z.number().int().positive(),
  inputSchema: z.record(z.string(), z.json()),
  outputSchema: z.record(z.string(), z.json()),
  policy: WorkflowExecutionPolicySchema,
  nodes: z.array(WorkflowNodeSchema),
  edges: z.array(WorkflowEdgeSchema),
}).strict();

export const WorkflowLayoutSchema = z.object({
  workflowId: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  workflowVersion: z.number().int().positive(),
  nodes: z.array(z.object({
    nodeId: z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,63}$/),
    x: z.number().finite(),
    y: z.number().finite(),
  }).strict()),
}).strict();

export const WorkflowDefinitionJsonSchema = z.toJSONSchema(WorkflowDefinitionSchema);
export const WorkflowLayoutJsonSchema = z.toJSONSchema(WorkflowLayoutSchema);
export const SupportedWorkflowSchemaVersion = 1;

export type WorkflowDefinition = z.infer<typeof WorkflowDefinitionSchema>;
export type WorkflowNode = z.infer<typeof WorkflowNodeSchema>;
export type WorkflowEdge = z.infer<typeof WorkflowEdgeSchema>;
export type WorkflowPort = z.infer<typeof WorkflowPortSchema>;
export type WorkflowLayout = z.infer<typeof WorkflowLayoutSchema>;
export type WorkflowPortValueType = z.infer<typeof WorkflowPortValueTypeSchema>;
