import {
  getWorkflowTemplateAvailability,
  WorkflowTemplateCatalog,
  WorkflowTemplateCatalogResponseSchema,
} from '@djaveb/domain/workflows';

const currentRuntimeReadiness = {
  outboundRoute: 'unverified',
  workflowExecutors: 'unverified',
  capabilities: {},
} as const;

export const getWorkflowTemplateCatalog = () => WorkflowTemplateCatalogResponseSchema.parse({
  templates: WorkflowTemplateCatalog.map((template) => ({
    template,
    availability: getWorkflowTemplateAvailability(template, currentRuntimeReadiness),
  })),
  trialAllowance: { status: 'unavailable', reason: 'quota_source_unavailable' },
});
