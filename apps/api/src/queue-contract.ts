import { IdentifierSchema } from '@djaveb/core';
import { WorkflowQueueMessageSchema } from '@djaveb/domain/workflows';
import { z } from 'zod';

const TaggedApiQueueMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('workflow'), outboxId: IdentifierSchema }).strict(),
  z.object({ type: z.literal('demo_sms_dispatch'), jobId: IdentifierSchema }).strict(),
]);

export const ApiQueueMessageSchema = z.union([TaggedApiQueueMessageSchema, WorkflowQueueMessageSchema]);

export type ApiQueueMessage = z.infer<typeof ApiQueueMessageSchema>;
