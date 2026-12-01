import { IdentifierSchema } from '@djaveb/core';
import { z } from 'zod';

export const WorkflowQueueMessageSchema = z.object({
  outboxId: IdentifierSchema,
}).strict();

export type WorkflowQueueMessage = z.infer<typeof WorkflowQueueMessageSchema>;
