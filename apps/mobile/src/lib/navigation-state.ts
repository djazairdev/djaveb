import type { WorkflowTemplateCatalogResponse } from '@djaveb/api-client';

type WorkflowTemplate = WorkflowTemplateCatalogResponse['templates'][number];

export type MobileRouteState =
  | Readonly<{ route: 'welcome' | 'deviceSetup' | 'templateCatalog' }>
  | Readonly<{ route: 'templateInput'; template: WorkflowTemplate }>;

export type CatalogContinuationState = Readonly<{
  nativeCheck: 'checking' | 'ready' | 'error' | 'timeout';
  apiCheck: 'checking' | 'reachable' | 'offline' | 'error' | 'timeout';
}>;

export const initialMobileRouteState: MobileRouteState = Object.freeze({ route: 'welcome' });

export const continueToDeviceSetup = (state: MobileRouteState): MobileRouteState => (
  state.route === 'welcome' ? Object.freeze({ route: 'deviceSetup' }) : state
);

export const canContinueToTemplateCatalog = (checks: CatalogContinuationState): boolean =>
  checks.nativeCheck !== 'checking' && checks.apiCheck !== 'checking';

export const getSetupPrimaryAction = (checks: CatalogContinuationState): 'browseTemplates' | 'recheck' =>
  canContinueToTemplateCatalog(checks) ? 'browseTemplates' : 'recheck';

export const continueToTemplateCatalog = (
  state: MobileRouteState,
  checks: CatalogContinuationState,
): MobileRouteState => (
  state.route === 'deviceSetup' && canContinueToTemplateCatalog(checks)
    ? Object.freeze({ route: 'templateCatalog' })
    : state
);

export const backToDeviceSetup = (state: MobileRouteState): MobileRouteState => (
  state.route === 'templateCatalog' ? Object.freeze({ route: 'deviceSetup' }) : state
);

export const openOrderTemplateInput = (
  state: MobileRouteState,
  template: WorkflowTemplate,
): MobileRouteState => (
  state.route === 'templateCatalog' && template.template.id === 'order-confirmation'
    ? Object.freeze({ route: 'templateInput', template })
    : state
);

export const backToTemplateCatalog = (state: MobileRouteState): MobileRouteState => (
  state.route === 'templateInput' ? Object.freeze({ route: 'templateCatalog' }) : state
);
