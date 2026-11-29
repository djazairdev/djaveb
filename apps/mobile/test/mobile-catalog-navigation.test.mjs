import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  backToDeviceSetup,
  canContinueToTemplateCatalog,
  continueToDeviceSetup,
  continueToTemplateCatalog,
  getSetupPrimaryAction,
  initialMobileRouteState,
} from '../src/lib/navigation-state.ts';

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
