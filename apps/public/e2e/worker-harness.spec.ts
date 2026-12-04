import { expect, test, type Page } from '@playwright/test';
import { installLocalTurnstile } from './turnstile-fixture.ts';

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

test('local worker stack serves the landing and public verification config backed by a real API Worker', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#demo-call-phone')).toBeVisible();
  const config = await page.request.get('/api/v1/demo-verification-config');
  expect(config.ok()).toBe(true);
  expect(await config.json()).toEqual({ siteKey: 'test-only-site-key', action: 'demo_phone_verification' });
  const health = await page.request.get('/__e2e/api-health');
  expect(health.ok()).toBe(true);
  expect(await health.json()).toEqual({ status: 'ok' });
});

test('verification modal stays read-only until explicit consent and submission', async ({ page }) => {
  const mutating: string[] = [];
  const verificationCalls: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      mutating.push(`${request.method()} ${request.url()}`);
    }
    const pathname = new URL(request.url()).pathname;
    if (pathname.startsWith('/api/v1/demo-verification')) {
      verificationCalls.push(pathname);
    }
  });
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  await expect(dialog.getByTestId('turnstile-widget')).toHaveAttribute('data-status', 'verified');
  await expect(dialog.locator('#verify-turnstile')).toHaveAttribute('data-e2e-action', 'demo_phone_verification');
  await expect(dialog.locator('#verify-send')).toBeEnabled();
  await expect(dialog.locator('#verify-consent')).not.toBeChecked();
  expect(mutating).toEqual([]);
  expect(verificationCalls).toEqual(['/api/v1/demo-verification-config']);
});

test('repeated Enter submissions are gated until explicit consent', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') {
      posts.push(request.url());
    }
  });
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await dialog.locator('#verify-number').focus();
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(300);
  await expect(dialog.locator('#verify-send')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.locator('#demo-call-phone').fill('0770123456');
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByTestId('verification-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByTestId('verification-dialog')).toBeVisible();
  await page.waitForTimeout(300);
  expect(posts).toEqual([]);
});

test('confirmation step centers on desktop and honors safe-area insets on mobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  const desktopBox = await dialog.boundingBox();
  expect(desktopBox).not.toBeNull();
  if (desktopBox) {
    expect(desktopBox.width).toBeLessThanOrEqual(560);
    expect(Math.abs(desktopBox.x + desktopBox.width / 2 - 640)).toBeLessThan(8);
    expect(desktopBox.y).toBeGreaterThan(0);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await openModal(page);
  const mobileDialog = page.getByTestId('verification-dialog');
  await expect(mobileDialog).toBeVisible();
  const mobileBox = await mobileDialog.boundingBox();
  expect(mobileBox).not.toBeNull();
  if (mobileBox) {
    expect(mobileBox.x).toBeLessThanOrEqual(1);
    expect(mobileBox.width).toBeGreaterThanOrEqual(389);
  }
  const markup = await mobileDialog.innerHTML();
  expect(markup).toContain('safe-area-inset-top');
  expect(markup).toContain('safe-area-inset-bottom');
  const headerPadding = await mobileDialog.locator('div').first().evaluate((node) => getComputedStyle(node).paddingTop);
  expect(Number.parseFloat(headerPadding)).toBeGreaterThanOrEqual(20);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
