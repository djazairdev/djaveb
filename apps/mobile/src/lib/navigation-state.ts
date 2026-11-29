import type { WorkflowTemplateCatalogResponse } from '@djaveb/api-client';

type WorkflowTemplate = WorkflowTemplateCatalogResponse['templates'][number];

export type MobileRouteState =
  | Readonly<{ route: 'welcome' | 'deviceSetup' | 'templateCatalog' | 'templateUnavailable' }>
  | Readonly<{ route: 'templateInput'; template: WorkflowTemplate }>;

export type CatalogContinuationState = Readonly<{
  nativeCheck: 'checking' | 'ready' | 'error' | 'timeout';
  apiCheck: 'checking' | 'reachable' | 'offline' | 'error' | 'timeout';
}>;

export const initialMobileRouteState: MobileRouteState = Object.freeze({ route: 'welcome' });
export const templateUnavailableActions = Object.freeze(['backToCatalog'] as const);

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
  state.route === 'templateInput' || state.route === 'templateUnavailable'
    ? Object.freeze({ route: 'templateCatalog' })
    : state
);

export const continueToTemplateUnavailable = (
  state: MobileRouteState,
  isValidationSuccessful: boolean,
  availability: unknown,
): MobileRouteState => (
  state.route === 'templateInput' && canContinueToTemplateUnavailable(isValidationSuccessful, availability)
    ? Object.freeze({ route: 'templateUnavailable' })
    : state
);

export const canContinueToTemplateUnavailable = (
  isValidationSuccessful: boolean,
  availability: unknown,
): boolean => isValidationSuccessful && isUnavailableTemplateAvailability(availability);

const isUnavailableTemplateAvailability = (availability: unknown): boolean => {
  if (
    typeof availability !== 'object'
    || availability === null
    || !('status' in availability)
    || availability.status !== 'unavailable'
    || !('missingRequirements' in availability)
    || Object.keys(availability).length !== 2
    || !Array.isArray(availability.missingRequirements)
  ) return false;
  const missingRequirements = availability.missingRequirements;
  return missingRequirements.length === Object.keys(missingRequirements).length
    && missingRequirements.every((requirement) => typeof requirement === 'string');
};
