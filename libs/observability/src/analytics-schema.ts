import { z } from 'zod';
import { getAllowedAnalyticsSources } from './analytics-source-rules.ts';

const localeSchema = z.enum(['ar', 'fr', 'en']);
const modeSchema = z.enum(['simulation', 'live_test', 'not_applicable']);
const sourceSchema = z.enum(['web', 'mobile', 'api', 'device', 'voice', 'workflow']);
const environmentSchema = z.enum(['development', 'staging', 'production']);
const uuidSchema = z.string().uuid();
const safeTokenSchema = z.string().min(1).max(64).regex(/^[a-z][a-z0-9_.-]*$/);
const safeVersionSchema = z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[A-Za-z0-9.-]+)?$/);
const templateIdSchema = z.enum([
  'order-confirmation',
  'appointment-confirmation',
  'delivery-coordination',
  'customer-satisfaction',
  'ai-receptionist',
]);
const consentStateSchema = z.enum(['granted', 'denied', 'not_requested', 'withdrawn']);
const resultStatusSchema = z.enum([
  'confirmed',
  'cancelled',
  'correction_requested',
  'attendance_confirmed',
  'reschedule_requested',
  'available',
  'alternative_window_requested',
  'unavailable',
  'rated',
  'declined',
  'needs_followup',
  'answered',
  'callback_requested',
  'needs_human',
  'unknown',
  'no_answer',
  'wrong_recipient',
  'opt_out',
  'technical_failure',
  'stopped',
  'uncertain',
]);
const reasonCodeSchema = z.enum([
  'available',
  'unsupported_device',
  'unknown_device',
  'permission_denied',
  'service_unavailable',
  'network_unavailable',
  'quota_exhausted',
  'invalid_input',
  'duplicate_request',
  'provider_error',
  'user_stopped',
  'not_applicable',
]);
const stepSchema = z.enum([
  'welcome',
  'compatibility',
  'shizuku_setup',
  'device_readiness',
  'template_catalog',
  'template_input',
  'call_review',
]);
const timeBucketSchema = z.enum(['under_10s', '10_30s', '30_60s', '1_5m', 'over_5m']);
const capabilitySchema = z.enum(['shizuku', 'call_control', 'microphone', 'notifications']);
const templateCapabilitySchema = z.enum(['live', 'simulation', 'unavailable']);
const compatibilityStatusSchema = z.enum(['supported', 'unknown', 'unsupported']);
const operatingSystemSchema = z.enum(['android', 'ios', 'other']);
const ctaLocationSchema = z.enum(['header', 'hero', 'footer', 'pricing', 'sticky', 'other']);
const feedbackCategorySchema = z.enum(['usability', 'compatibility', 'call_quality', 'other']);
const supportCategorySchema = z.enum(['setup', 'device', 'account', 'privacy', 'other']);
const privacyRequestTypeSchema = z.enum(['access', 'delete', 'withdraw']);
const dailyCallRangeSchema = z.enum(['0_10', '11_50', '51_200', 'over_200']);
const businessSectorSchema = z.enum(['retail', 'clinic', 'delivery', 'services', 'other']);

const appVersionSchema = safeVersionSchema;
const campaignIdSchema = z.enum(['unknown']);
const releaseIdSchema = safeTokenSchema;
const durationBucketSchema = z.enum(['under_30s', '30_60s', '1_3m', 'over_3m']);

const envelopeSchema = z.object({
  eventId: uuidSchema,
  schemaVersion: z.literal(1),
  occurredAt: z.iso.datetime({ offset: false }),
  source: sourceSchema,
  environment: environmentSchema,
  mode: modeSchema,
  anonymousId: uuidSchema.optional(),
  installationId: uuidSchema.optional(),
  sessionId: uuidSchema.optional(),
  runId: uuidSchema.optional(),
  attemptId: uuidSchema.optional(),
  templateId: templateIdSchema.optional(),
  templateVersion: z.number().int().positive().max(1000).optional(),
  appVersion: appVersionSchema.optional(),
  locale: localeSchema.optional(),
  operatingSystem: operatingSystemSchema.optional(),
  campaignId: campaignIdSchema.optional(),
});

const eventSchema = <TName extends string, TProperties extends z.ZodTypeAny>(
  eventName: TName,
  properties: TProperties,
) => envelopeSchema.extend({
  eventName: z.literal(eventName),
  properties,
}).strict();

const landingViewedProperties = z.object({
  campaignId: campaignIdSchema.optional(),
  locale: localeSchema,
  consentState: consentStateSchema,
}).strict();
const demoCtaClickedProperties = z.object({
  campaignId: campaignIdSchema.optional(),
  locale: localeSchema,
  location: ctaLocationSchema,
  consentState: consentStateSchema,
}).strict();
const downloadProperties = z.object({
  releaseId: releaseIdSchema,
  responseStatus: z.enum(['success', 'unavailable', 'failed']),
}).strict();
const appFirstOpenedProperties = z.object({ locale: localeSchema }).strict();
const appSessionStartedProperties = z.object({ locale: localeSchema }).strict();
const onboardingStartedProperties = z.object({ step: stepSchema }).strict();
const onboardingStepCompletedProperties = z.object({
  step: stepSchema,
  elapsed: timeBucketSchema,
}).strict();
const compatibilityProperties = z.object({
  status: compatibilityStatusSchema,
  reasonCode: reasonCodeSchema,
  operatingSystem: operatingSystemSchema.optional(),
}).strict();
const shizukuSetupProperties = z.object({
  state: z.enum(['started', 'completed', 'not_running', 'denied', 'revoked']),
  elapsed: timeBucketSchema.optional(),
}).strict();
const permissionProperties = z.object({ capability: capabilitySchema }).strict();
const deviceReadyProperties = z.object({
  reasonCode: reasonCodeSchema,
  state: z.literal('ready'),
}).strict();
const deviceUnavailableProperties = z.object({
  reasonCode: reasonCodeSchema,
  state: z.enum(['unavailable', 'busy', 'revoked']),
}).strict();
const templateProperties = z.object({
  templateId: templateIdSchema,
  templateVersion: z.number().int().positive().max(1000),
  capability: templateCapabilitySchema,
}).strict();
const inputValidationProperties = z.object({
  valid: z.boolean(),
  reasonCode: reasonCodeSchema.optional(),
}).strict();
const authorizationRequestProperties = z.object({
  templateId: templateIdSchema,
  templateVersion: z.number().int().positive().max(1000),
  mode: modeSchema,
}).strict();
const authorizationResultProperties = z.object({
  reasonCode: reasonCodeSchema,
}).strict();
const callStartedProperties = z.object({ attemptId: uuidSchema }).strict();
const callConnectedProperties = z.object({ attemptId: uuidSchema }).strict();
const callEndedProperties = z.object({
  attemptId: uuidSchema,
  duration: durationBucketSchema,
  reasonCode: reasonCodeSchema.optional(),
}).strict();
const workflowProperties = z.object({
  templateId: templateIdSchema,
  templateVersion: z.number().int().positive().max(1000),
  result: resultStatusSchema,
  mode: modeSchema,
  technicalStatus: z.enum(['completed', 'failed']),
}).strict();
const liveCompletionProperties = z.object({
  technicalStatus: z.literal('completed'),
}).strict();
const verifiedOutcomeProperties = z.object({ result: resultStatusSchema }).strict();
const stopProperties = z.object({ reasonCode: reasonCodeSchema }).strict();
const quotaProperties = z.object({ remainingAllowance: z.number().int().nonnegative().max(1000) }).strict();
const feedbackProperties = z.object({
  category: feedbackCategorySchema,
  rating: z.number().int().min(1).max(5).optional(),
  success: z.boolean(),
}).strict();
const pilotProperties = z.object({
  businessSector: businessSectorSchema,
  desiredWorkflow: templateIdSchema,
  dailyCallRange: dailyCallRangeSchema,
  dedicatedDevice: z.enum(['yes', 'no', 'unsure']),
  success: z.boolean(),
}).strict();
const supportProperties = z.object({ category: supportCategorySchema, success: z.boolean() }).strict();
const privacyRequestProperties = z.object({ type: privacyRequestTypeSchema, success: z.boolean() }).strict();

const analyticsEventCatalogSchema = z.union([
  eventSchema('landing_viewed', landingViewedProperties),
  eventSchema('demo_cta_clicked', demoCtaClickedProperties),
  eventSchema('apk_download_requested', downloadProperties),
  eventSchema('apk_download_served', downloadProperties),
  eventSchema('app_first_opened', appFirstOpenedProperties).extend({ installationId: uuidSchema }).strict(),
  eventSchema('app_session_started', appSessionStartedProperties).extend({
    installationId: uuidSchema,
    sessionId: uuidSchema,
  }).strict(),
  eventSchema('onboarding_started', onboardingStartedProperties),
  eventSchema('onboarding_step_completed', onboardingStepCompletedProperties),
  eventSchema('compatibility_checked', compatibilityProperties),
  eventSchema('shizuku_setup_started', shizukuSetupProperties),
  eventSchema('shizuku_setup_completed', shizukuSetupProperties),
  eventSchema('permission_prompted', permissionProperties),
  eventSchema('permission_granted', permissionProperties),
  eventSchema('permission_denied', permissionProperties),
  eventSchema('device_ready', deviceReadyProperties),
  eventSchema('device_unavailable', deviceUnavailableProperties),
  eventSchema('template_viewed', templateProperties),
  eventSchema('template_selected', templateProperties),
  eventSchema('demo_input_validated', inputValidationProperties),
  eventSchema('demo_authorization_requested', authorizationRequestProperties),
  eventSchema('demo_authorization_granted', authorizationResultProperties).extend({ runId: uuidSchema }).strict(),
  eventSchema('demo_authorization_denied', authorizationResultProperties),
  eventSchema('call_attempt_started', callStartedProperties),
  eventSchema('call_connected', callConnectedProperties),
  eventSchema('call_attempt_ended', callEndedProperties),
  eventSchema('workflow_run_completed', workflowProperties).refine(
    (event) => event.properties.technicalStatus === 'completed',
  ),
  eventSchema('workflow_run_failed', workflowProperties).refine(
    (event) => event.properties.technicalStatus === 'failed',
  ),
  eventSchema('first_live_call_completed', liveCompletionProperties).extend({ trialId: uuidSchema }).strict(),
  eventSchema('repeat_live_call_completed', liveCompletionProperties).extend({ trialId: uuidSchema }).strict(),
  eventSchema('demo_outcome_verified', verifiedOutcomeProperties),
  eventSchema('call_stopped', stopProperties),
  eventSchema('opt_out_registered', stopProperties),
  eventSchema('quota_exhausted', quotaProperties),
  eventSchema('feedback_submitted', feedbackProperties),
  eventSchema('pilot_request_submitted', pilotProperties),
  eventSchema('support_request_submitted', supportProperties),
  eventSchema('data_deletion_requested', privacyRequestProperties),
]);

export type AnalyticsEvent = z.infer<typeof analyticsEventCatalogSchema>;
export type AnalyticsEventName = AnalyticsEvent['eventName'];
export type AnalyticsEventMode = z.infer<typeof modeSchema>;
export type AnalyticsEventSource = z.infer<typeof sourceSchema>;

export const AnalyticsEventSchema = analyticsEventCatalogSchema.superRefine((event, context) => {
  if (!getAllowedAnalyticsSources(event.eventName).includes(event.source)) {
    context.addIssue({ code: 'custom', path: ['source'], message: 'invalid_event_source' });
  }
});
