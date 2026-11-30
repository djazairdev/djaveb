import { z } from 'zod';
import { WorkflowTemplateMetadataSchema } from './catalog.ts';

export const WorkflowTemplateAvailabilitySchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('available'), missingRequirements: z.tuple([]) }).strict(),
  z.object({ status: z.literal('unavailable'), missingRequirements: z.array(z.string()) }).strict(),
]);

export const TrialAllowanceSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('available'), remainingCalls: z.number().int().safe().nonnegative() }).strict(),
  z.object({ status: z.literal('unavailable'), reason: z.literal('quota_source_unavailable') }).strict(),
]);

export const WorkflowTemplateCatalogEntrySchema = z.object({
  template: WorkflowTemplateMetadataSchema,
  availability: WorkflowTemplateAvailabilitySchema,
}).strict();

export const WorkflowTemplateCatalogResponseSchema = z.object({
  templates: z.array(WorkflowTemplateCatalogEntrySchema),
  trialAllowance: TrialAllowanceSchema,
}).strict();

export type WorkflowTemplateCatalogEntry = z.infer<typeof WorkflowTemplateCatalogEntrySchema>;
export type WorkflowTemplateCatalogResponse = z.infer<typeof WorkflowTemplateCatalogResponseSchema>;
export type TrialAllowance = z.infer<typeof TrialAllowanceSchema>;
