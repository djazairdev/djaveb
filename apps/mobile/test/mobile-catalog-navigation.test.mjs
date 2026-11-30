import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  backToDeviceSetup,
  backToTemplateCatalog,
  canContinueToTemplateCatalog,
  continueToDeviceSetup,
  continueToTemplateCatalog,
  canContinueToTemplateUnavailable,
  continueToTemplateUnavailable,
  getSetupPrimaryAction,
  initialMobileRouteState,
  openOrderTemplateInput,
  templateUnavailableActions,
} from '../src/lib/navigation-state.ts';

const orderTemplate = { template: { id: 'order-confirmation', version: 1 } };
const appointmentTemplate = { template: { id: 'appointment-confirmation', version: 1 } };

test('catalog is available after both checks resolve, including timeout and error results', () => {
  const checks = { apiCheck: 'timeout', nativeCheck: 'error' };
  const setupState = continueToDeviceSetup(initialMobileRouteState);

  assert.equal(canContinueToTemplateCatalog(checks), true);
  assert.equal(canContinueToTemplateCatalog({ apiCheck: 'reachable', nativeCheck: 'ready' }), true);
  assert.equal(getSetupPrimaryAction(checks), 'browseTemplates');
  assert.equal(getSetupPrimaryAction({ apiCheck: 'reachable', nativeCheck: 'ready' }), 'browseTemplates');
  assert.deepEqual(continueToTemplateCatalog(setupState, checks), { route: 'templateCatalog' });
});

test('catalog remains unavailable while either initial check is unresolved', () => {
  const setupState = continueToDeviceSetup(initialMobileRouteState);

  assert.equal(canContinueToTemplateCatalog({ apiCheck: 'reachable', nativeCheck: 'checking' }), false);
  assert.equal(canContinueToTemplateCatalog({ apiCheck: 'checking', nativeCheck: 'ready' }), false);
  assert.equal(getSetupPrimaryAction({ apiCheck: 'reachable', nativeCheck: 'checking' }), 'recheck');
  assert.deepEqual(
    continueToTemplateCatalog(setupState, { apiCheck: 'checking', nativeCheck: 'ready' }),
    setupState,
  );
});

test('catalog route is guarded and back returns to device setup', () => {
  const checks = { apiCheck: 'offline', nativeCheck: 'timeout' };

  assert.equal(continueToTemplateCatalog(initialMobileRouteState, checks), initialMobileRouteState);
  assert.deepEqual(backToDeviceSetup({ route: 'templateCatalog' }), { route: 'deviceSetup' });
  assert.equal(backToDeviceSetup(initialMobileRouteState), initialMobileRouteState);
});

test('only the order template opens its input form, regardless of call availability', () => {
  const catalogState = { route: 'templateCatalog' };
  const opened = openOrderTemplateInput(catalogState, orderTemplate);

  assert.deepEqual(opened, { route: 'templateInput', template: orderTemplate });
  assert.equal(openOrderTemplateInput(catalogState, appointmentTemplate), catalogState);
  assert.equal(openOrderTemplateInput(initialMobileRouteState, orderTemplate), initialMobileRouteState);
  assert.deepEqual(backToTemplateCatalog(opened), catalogState);
  assert.equal(backToTemplateCatalog(catalogState), catalogState);
});

test('successful form review opens only the API-backed unavailable branch and stores no input', () => {
  const inputState = { route: 'templateInput', template: orderTemplate };
  const unavailable = { status: 'unavailable', missingRequirements: ['outbound_route'] };
  const reviewState = continueToTemplateUnavailable(inputState, true, unavailable);

  assert.deepEqual(reviewState, { route: 'templateUnavailable' });
  assert.deepEqual(Object.keys(reviewState), ['route']);
  assert.equal('template' in reviewState, false);
  assert.equal('orderInput' in reviewState, false);
  assert.equal('destination' in reviewState, false);
  assert.equal('consent' in reviewState, false);
  assert.equal(continueToTemplateUnavailable(inputState, false, unavailable), inputState);
  assert.equal(continueToTemplateUnavailable(inputState, true, { status: 'available', missingRequirements: [] }), inputState);
  assert.equal(continueToTemplateUnavailable(inputState, true, { status: 'unknown' }), inputState);
  assert.equal(continueToTemplateUnavailable(inputState, true, { status: 'unavailable', missingRequirements: [], orderInput: { amount: '2' } }), inputState);
  const sparseRequirements = [];
  sparseRequirements.length = 1;
  assert.equal(continueToTemplateUnavailable(inputState, true, { status: 'unavailable', missingRequirements: sparseRequirements }), inputState);
  assert.equal(continueToTemplateUnavailable({ route: 'templateCatalog' }, true, unavailable).route, 'templateCatalog');
  assert.equal(canContinueToTemplateUnavailable(false, unavailable), false);
  assert.equal(canContinueToTemplateUnavailable(true, unavailable), true);
  assert.equal(canContinueToTemplateUnavailable(true, { status: 'available', missingRequirements: [] }), false);
  assert.equal(canContinueToTemplateUnavailable(true, { status: 'unknown' }), false);
});

test('unavailable review exposes only safe return navigation', () => {
  const reviewState = { route: 'templateUnavailable' };

  assert.deepEqual(templateUnavailableActions, ['backToCatalog']);
  assert.deepEqual(backToTemplateCatalog(reviewState), { route: 'templateCatalog' });
  assert.equal('destination' in reviewState, false);
  assert.equal('consent' in reviewState, false);
  assert.equal('call' in reviewState, false);
});
