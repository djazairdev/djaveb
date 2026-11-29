import { Hono } from 'hono';
import type { ApiBindings, ApiVariables } from '../api-types.ts';
import { getWorkflowTemplateCatalog } from '../services/workflow-template-catalog.ts';

export const createWorkflowTemplateRoutes = () => {
  const routes = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();
  routes.get('/workflow-templates', (context) => context.json(getWorkflowTemplateCatalog()));
  return routes;
};
