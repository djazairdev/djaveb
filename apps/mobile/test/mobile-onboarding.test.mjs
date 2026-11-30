import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnalyticsEventSchema } from '@djaveb/observability';
import { buildOnboardingStartedEvent, createWelcomeEntryRecorder } from '../src/lib/mobile-onboarding.ts';
import { loadMobileLocale, persistMobileLocale, resolveMobileLocale } from '../src/lib/mobile-locale.ts';
import { continueToDeviceSetup, initialMobileRouteState } from '../src/lib/navigation-state.ts';

test('mobile locale follows saved choice, supported system language, then Arabic', () => {
  assert.equal(resolveMobileLocale({ preferredLocale: 'fr', systemLocale: 'ar' }), 'fr');
  assert.equal(resolveMobileLocale({ preferredLocale: 'unsupported', systemLocale: 'en-US' }), 'en');
  assert.equal(resolveMobileLocale({ preferredLocale: '', systemLocale: 'fr-FR' }), 'fr');
  assert.equal(resolveMobileLocale({ preferredLocale: '', systemLocale: 'de-DE' }), 'ar');
});

test('mobile locale load reports native read errors and timeouts for visible recovery', async () => {
  assert.deepEqual(await loadMobileLocale(async () => ({ preferredLocale: '', systemLocale: 'fr' })), {
    status: 'ready',
    locale: 'fr',
  });
  assert.deepEqual(await loadMobileLocale(async () => Promise.reject(new Error('native_read_failed'))), {
    status: 'unavailable',
  });
  assert.deepEqual(await loadMobileLocale(() => new Promise(() => undefined), 1), {
    status: 'unavailable',
  });
});

test('locale save keeps the active language unchanged when native persistence fails', async () => {
  const failedSave = await persistMobileLocale('fr', 'en', async () => Promise.reject(new Error('native_write_failed')));
  const unexpectedValue = await persistMobileLocale('fr', 'en', async () => 'ar');
  const saved = await persistMobileLocale('fr', 'en', async (locale) => locale);

  assert.deepEqual(failedSave, { status: 'failed', locale: 'fr' });
  assert.deepEqual(unexpectedValue, { status: 'failed', locale: 'fr' });
  assert.deepEqual(saved, { status: 'saved', locale: 'en' });
});

test('welcome continues to the implemented device setup route', () => {
  assert.equal(initialMobileRouteState.route, 'welcome');
  assert.deepEqual(continueToDeviceSetup(initialMobileRouteState), { route: 'deviceSetup' });
  const deviceSetupState = continueToDeviceSetup(initialMobileRouteState);
  assert.equal(continueToDeviceSetup(deviceSetupState), deviceSetupState);
});

test('welcome analytics carries the selected locale and records once per entry', async () => {
  const event = buildOnboardingStartedEvent({
    appVersion: '0.1.0',
    eventId: '123e4567-e89b-12d3-a456-426614174001',
    locale: 'fr',
    occurredAt: '2026-11-29T12:00:00.000Z',
  });
  assert.equal(AnalyticsEventSchema.safeParse(event).success, true);
  assert.equal(event.properties.step, 'welcome');
  assert.equal(event.locale, 'fr');

  const recorded = [];
  const recordEntry = createWelcomeEntryRecorder(async (locale) => {
    recorded.push(locale);
    return 'accepted';
  });
  const first = recordEntry('fr');
  const rerender = recordEntry('en');
  assert.equal(first, rerender);
  assert.equal(await first, 'accepted');
  assert.deepEqual(recorded, ['fr']);
});
