import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { DashboardHome } from '../src/dashboard-home.mjs';
import { moneyFromMajorText } from '../src/dashboard-runtime.mjs';
import { QueryProvider } from '../src/lib/QueryProvider.mjs';

const renderDashboard = (props) => renderToString(createElement(QueryProvider, null, createElement(DashboardHome, props)));

test('Arabic dashboard renders an honest RTL session-loading state', async () => {
  const html = renderDashboard();
  assert.match(html, /<main[^>]+lang="ar"[^>]+dir="rtl"/);
  assert.match(html, /<h1>Djaveb<\/h1>/);
  assert.match(html, /جارٍ التحقق من الجلسة/);
  assert.doesNotMatch(html, /confirmed|online|connected device/i);
});

test('French and English preference render localized LTR dashboard content', () => {
  const french = renderDashboard({ initialLocale: 'fr' });
  const english = renderDashboard({ initialLocale: 'en' });
  assert.match(french, /lang="fr"[^>]+dir="ltr"/);
  assert.match(french, /Vérification de la session/);
  assert.match(english, /lang="en"[^>]+dir="ltr"/);
  assert.match(english, /Checking your session/);
});

test('signed-in dashboard exposes the persisted language selector', () => {
  const html = renderDashboard({
    initialLocale: 'fr',
    initialSession: { user: { email: 'founder@example.test' }, organizations: [], activeOrganizationId: null },
  });
  assert.match(html, /aria-label="Langue"/);
  assert.match(html, /<option value="ar">Arabe<\/option>/);
  assert.match(html, /<option value="fr"(?: selected="")?>Français<\/option>/);
  assert.match(html, /<option value="en">Anglais<\/option>/);
});

test('dashboard money input converts decimal text to exact DZD minor units', () => {
  assert.deepEqual(moneyFromMajorText('0.01', 'DZD'), { amount_minor: 1, currency: 'DZD' });
  assert.deepEqual(moneyFromMajorText('45.2', 'DZD'), { amount_minor: 4520, currency: 'DZD' });
  assert.throws(() => moneyFromMajorText('0.001', 'DZD'), /fractional digits/);
  assert.throws(() => moneyFromMajorText('1e2', 'DZD'), /decimal amount/);
});

test('dashboard uses typed same-origin API client methods and labels orders synthetic', async () => {
  const source = await readFile(new URL('../src/dashboard-home.mjs', import.meta.url), 'utf8');
  const clientSource = await readFile(new URL('../../../libs/api-client/src/index.ts', import.meta.url), 'utf8');
  const hooks = await readFile(new URL('../src/features/dashboard/hooks.ts', import.meta.url), 'utf8');
  const api = await readFile(new URL('../src/features/dashboard/api.ts', import.meta.url), 'utf8');
  for (const method of ['useDashboardSession', 'useDashboardOrders', 'useDashboardDevices', 'useDashboardOutcomes', 'useDashboardReviews', 'useSendSignInCode', 'useVerifySignInCode', 'useCreateWorkspace', 'useSetActiveWorkspace', 'useCreateOrder', 'useTurnstileConfig']) {
    assert.match(hooks, new RegExp(`export const ${method}`), `missing dashboard hook: ${method}`);
  }
  assert.match(api, /createApiClient\(\)/);
  assert.doesNotMatch(source, /\bfetch\(/);
  assert.match(source, /syntheticNotice/);
  assert.match(source, /formatMoney\(order\.total\.amount_minor, order\.total\.currency, locale\)/);
  assert.match(source, /formatDateTime\(order\.createdAt, locale/);
  assert.match(clientSource, /\/api\/v1\/turnstile-config/);
  assert.match(clientSource, /cf-turnstile-response/);
  assert.match(source, /turnstileToken/);
  assert.doesNotMatch(source, /Accept-Language|navigator\.language/);
});

test('root document uses the server-resolved locale and shared direction helper', async () => {
  const rootRoute = await readFile(new URL('../src/routes/__root.tsx', import.meta.url), 'utf8');
  const localeHelper = await readFile(new URL('../src/server/locale.ts', import.meta.url), 'utf8');
  assert.match(rootRoute, /loader: async \(\) => \(\{ locale: await readDashboardLocale\(\) \}\)/);
  assert.match(rootRoute, /<html lang=\{locale\} dir=\{getDirection\(locale\)\}>/);
  assert.match(localeHelper, /resolveLocale\(cookieValue\(cookie, 'djaveb\.locale'\), cookieValue\(cookie, 'djaveb\.market-default'\) \?\? 'ar'\)/);
});
