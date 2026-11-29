import { mobileApiClient } from '../../lib/api-client';

export const getWorkflowTemplateCatalog = (signal?: AbortSignal) => mobileApiClient.getWorkflowTemplateCatalog(signal);
