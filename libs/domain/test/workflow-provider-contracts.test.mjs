import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  normalizeStructuredExtractionResponse,
  StructuredExtractionRequestSchema,
  VoiceCallResultSchema,
  VoiceCallNodeConfigSchema,
  WorkflowRecordReadConfigSchema,
  WorkflowRecordUpdateConfigSchema,
} from '../src/workflows/index.ts';

const extractionSchema = {
  type: 'object',
  properties: { status: { type: 'string', enum: ['confirmed', 'cancelled'] } },
  required: ['status'],
  additionalProperties: false,
};

test('W08 validates the source and bounded extraction schema before provider use', () => {
  assert.equal(StructuredExtractionRequestSchema.safeParse({ sourceText: 'Confirmed', outputSchema: extractionSchema }).success, true);
  assert.equal(StructuredExtractionRequestSchema.safeParse({ sourceText: '', outputSchema: extractionSchema }).success, false);
  assert.equal(StructuredExtractionRequestSchema.safeParse({ sourceText: 'x'.repeat(8_193), outputSchema: extractionSchema }).success, false);
  assert.equal(StructuredExtractionRequestSchema.safeParse({ sourceText: 'Confirmed', outputSchema: { schema: 'x'.repeat(8_200) } }).success, false);
});

test('W08 returns validated extraction only and abstains for ambiguous, unavailable, malformed, and invalid values', () => {
  assert.deepEqual(normalizeStructuredExtractionResponse({ status: 'extracted', value: { status: 'confirmed' } }, extractionSchema), {
    status: 'extracted', value: { status: 'confirmed' },
  });
  assert.deepEqual(normalizeStructuredExtractionResponse({ status: 'ambiguous', reasonCode: 'ambiguous' }, extractionSchema), {
    status: 'abstained', reasonCode: 'ambiguous',
  });
  assert.deepEqual(normalizeStructuredExtractionResponse({ status: 'unavailable', reasonCode: 'provider_unavailable' }, extractionSchema), {
    status: 'abstained', reasonCode: 'provider_unavailable',
  });
  assert.deepEqual(normalizeStructuredExtractionResponse({ status: 'extracted', value: { status: 'maybe' } }, extractionSchema), {
    status: 'abstained', reasonCode: 'invalid_extracted_value',
  });
  assert.deepEqual(normalizeStructuredExtractionResponse({ status: 'extracted', value: { status: 'confirmed' }, mutate: true }, extractionSchema), {
    status: 'abstained', reasonCode: 'invalid_provider_response',
  });
  assert.deepEqual(normalizeStructuredExtractionResponse({ status: 'extracted', value: 'x'.repeat(17_000) }, extractionSchema), {
    status: 'abstained', reasonCode: 'invalid_provider_response',
  });
});

test('W06 normalizes only consistent outcome and reason pairs and rejects extra transcript-like fields', () => {
  const base = {
    runId: 'run-1',
    attemptId: 'attempt-1',
    templateId: 'order-confirmation',
    templateVersion: 1,
    status: 'confirmed',
    reasonCode: 'completed',
    durationMs: 42_000,
    mode: 'outbound',
  };
  assert.equal(VoiceCallResultSchema.safeParse(base).success, true);
  assert.equal(VoiceCallResultSchema.safeParse({ ...base, status: 'technical_failure' }).success, false);
  assert.equal(VoiceCallResultSchema.safeParse({ ...base, status: 'attendance_confirmed' }).success, false);
  assert.equal(VoiceCallResultSchema.safeParse({ ...base, transcript: 'private conversation' }).success, false);
  assert.equal(VoiceCallResultSchema.safeParse({ ...base, audio: 'base64' }).success, false);
  assert.equal(VoiceCallResultSchema.safeParse({ ...base, fields: { transcript: 'private conversation' } }).success, false);
});

test('W06 maps transport and stop failures to explicit safe outcomes', () => {
  const base = {
    runId: 'run-1', attemptId: 'attempt-1', templateId: 'order-confirmation', templateVersion: 1,
    durationMs: 0, mode: 'outbound',
  };
  assert.equal(VoiceCallResultSchema.safeParse({ ...base, status: 'technical_failure', reasonCode: 'provider_timeout' }).success, true);
  assert.equal(VoiceCallResultSchema.safeParse({ ...base, status: 'stopped', reasonCode: 'local_stop' }).success, true);
  assert.equal(VoiceCallResultSchema.safeParse({ ...base, status: 'uncertain', reasonCode: 'result_uncertain' }).success, true);
});

test('W06 binds call node config and normalized results to a registered template version', () => {
  const config = {
    templateId: 'order-confirmation', templateVersion: 1, agentVersion: 'order-confirmation-v1',
    direction: 'outbound', inputRef: 'input',
  };
  assert.equal(VoiceCallNodeConfigSchema.safeParse(config).success, true);
  assert.equal(VoiceCallNodeConfigSchema.safeParse({ ...config, templateVersion: 2 }).success, false);
  assert.equal(VoiceCallResultSchema.safeParse({
    runId: 'run-1', attemptId: 'attempt-1', templateId: 'order-confirmation', templateVersion: 2,
    status: 'confirmed', reasonCode: 'completed', durationMs: 100, mode: 'outbound',
  }).success, false);
});

test('W09 accepts workflow reference shapes and only the approved state transitions', () => {
  assert.equal(WorkflowRecordReadConfigSchema.safeParse({ recordIdRef: 'input.recordId' }).success, true);
  const update = { recordIdRef: 'input.recordId', expectedVersionRef: 'input.version', state: 'CONFIRMED' };
  assert.equal(WorkflowRecordUpdateConfigSchema.safeParse(update).success, true);
  assert.equal(WorkflowRecordUpdateConfigSchema.safeParse({ ...update, state: 'NEW' }).success, false);
  assert.equal(WorkflowRecordUpdateConfigSchema.safeParse({ ...update, idempotencyKey: 'client-controlled' }).success, false);
});
