import { expect, test, type Page } from '@playwright/test';
import { installLocalTurnstile, isCloudflareTurnstileChallengeUrl } from './turnstile-fixture.ts';

const openModal = async (page: Page, phone = '0550123456') => {
  await installLocalTurnstile(page);
  await page.goto('/');
  await expect(page.locator('#demo-call-phone')).toBeVisible();
  await expect.poll(async () => {
    await page.getByRole('radio').nth(1).click();
    return page.getByRole('radio').nth(1).getAttribute('aria-checked');
  }, { timeout: 15_000 }).toBe('true');
  await page.getByRole('radio').nth(0).click();
  await page.locator('#demo-call-phone').fill(phone);
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByTestId('verification-dialog')).toBeVisible();
};

const runJourney = async (page: Page, locale: string, phone: string) => {
  await page.context().clearCookies();
  await page.context().addCookies([{ name: 'djaveb.locale', value: locale, domain: 'localhost', path: '/' }]);
  await openModal(page, phone);
  const dialog = page.getByTestId('verification-dialog');
  await dialog.locator('#verify-number').fill('+213770123456');
  await dialog.locator('#verify-consent').check();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
};

test('no phone digits leave the browser during the landing journey', async ({ page }) => {
  const seen: Array<{ url: string; body: string }> = [];
  page.on('request', (request) => {
    seen.push({ url: request.url(), body: request.postData() ?? '' });
  });
  await runJourney(page, 'ar', '0550123456');
  await runJourney(page, 'fr', '٠٦٥٠١٢٣٤٥٦');
  expect(seen.length).toBeGreaterThan(0);
  const digitRuns = ['0550123456', '213550123456', '213770123456', '213650123456', '٠٦٥٠١٢٣٤٥٦'];
  for (const entry of seen) {
    const blob = `${decodeURIComponent(entry.url)}${entry.body}`;
    for (const run of digitRuns) {
      expect(blob).not.toContain(run);
    }
  }
  const remote = seen.filter((entry) => {
    if (!entry.url.startsWith('http')) return false;
    return !/^(localhost|127\.0\.0\.1)$/.test(new URL(entry.url).hostname);
  });
  expect(remote).toEqual([]);
  const analytics = seen.filter((entry) => /collect|analytics|telemetry|track|beacon/i.test(entry.url));
  expect(analytics).toEqual([]);
  const challenges = seen.filter((entry) => isCloudflareTurnstileChallengeUrl(entry.url));
  expect(challenges).toEqual([]);
});

test('the journey requests no microphone, camera, or audio playback', async ({ page }) => {
  await page.addInitScript(() => {
    const probe = { userMedia: 0, displayMedia: 0 };
    (window as unknown as { __mediaProbe: typeof probe }).__mediaProbe = probe;
    const devices = navigator.mediaDevices;
    if (devices !== undefined) {
      const originalUserMedia = devices.getUserMedia.bind(devices);
      devices.getUserMedia = ((...args: Parameters<typeof devices.getUserMedia>) => {
        probe.userMedia += 1;
        return originalUserMedia(...args);
      }) as typeof devices.getUserMedia;
      const originalDisplayMedia = devices.getDisplayMedia.bind(devices);
      devices.getDisplayMedia = ((...args: Parameters<typeof devices.getDisplayMedia>) => {
        probe.displayMedia += 1;
        return originalDisplayMedia(...args);
      }) as typeof devices.getDisplayMedia;
    }
  });
  await runJourney(page, 'ar', '0550123456');
  const probe = await page.evaluate(() => (window as unknown as { __mediaProbe: { userMedia: number; displayMedia: number } }).__mediaProbe);
  expect(probe).toEqual({ userMedia: 0, displayMedia: 0 });
  await expect(page.locator('audio, video')).toHaveCount(0);
  const microphone = await page.evaluate(async () => (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state);
  expect(microphone).not.toBe('granted');
});

test('release UI exposes no test hooks or fixture secrets', async ({ page }) => {
  const scriptUrls = new Set<string>();
  page.on('response', (response) => {
    if ((response.headers()['content-type'] ?? '').includes('javascript')) {
      scriptUrls.add(response.url());
    }
  });
  const markers = ['__e2e', 'local-e2e-turnstile-token', 'test-only-secret-key', 'local-e2e-only-not-a-secret'];
  const landing = await page.request.get('/');
  expect(landing.ok()).toBe(true);
  const html = await landing.text();
  for (const marker of markers) {
    expect(html).not.toContain(marker);
  }
  await page.goto('/');
  await expect(page.locator('#demo-call-phone')).toBeVisible();
  await page.waitForTimeout(500);
  expect(scriptUrls.size).toBeGreaterThan(0);
  for (const url of scriptUrls) {
    const body = await page.request.get(url).then((response) => response.text());
    for (const marker of markers) {
      expect(body).not.toContain(marker);
    }
  }
  const hooks = await page.evaluate(() => ({
    keys: Object.keys(window).filter((key) => key.includes('__e2e')),
    turnstile: (window as unknown as { turnstile?: unknown }).turnstile,
  }));
  expect(hooks.keys).toEqual([]);
  expect(hooks.turnstile).toBeUndefined();
});
