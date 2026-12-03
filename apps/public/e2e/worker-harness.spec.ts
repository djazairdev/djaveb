import { expect, test, type Page } from '@playwright/test';

const openModal = async (page: Page, phone = '0550123456') => {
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

test('local worker stack serves the landing and a healthy API backed by real D1', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#demo-call-phone')).toBeVisible();
  const health = await page.request.get('/api/health');
  expect(health.ok()).toBe(true);
  expect(await health.json()).toEqual({ status: 'ok' });
});

test('unavailable verification journey renders honest notices and fires no request', async ({ page }) => {
  const mutating: string[] = [];
  const verificationCalls: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      mutating.push(`${request.method()} ${request.url()}`);
    }
    if (request.url().includes('demo-verifications')) {
      verificationCalls.push(request.url());
    }
  });
  await page.goto('/');
  await expect(page.locator('form').getByText(/غير متاحة بعد|not yet available|pas encore disponibles/).first()).toBeVisible();
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  await expect(dialog.getByText(/خدمة التحقق غير متاحة بعد|Verification is not available yet|Le service de vérification n’est pas encore disponible/).first()).toBeVisible();
  await expect(dialog.locator('#verify-send')).toBeEnabled();
  await dialog.locator('#verify-send').click();
  await expect(dialog.getByTestId('turnstile-widget')).toHaveAttribute('data-status', 'unavailable');
  expect(mutating).toEqual([]);
  expect(verificationCalls).toEqual([]);
});

test('repeated and replayed submissions never emit a second request', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') {
      posts.push(request.url());
    }
  });
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  await dialog.locator('#verify-consent').check();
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
