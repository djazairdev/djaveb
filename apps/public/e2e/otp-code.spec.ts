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

test('challenge URL detection checks the parsed hostname', () => {
  expect(isCloudflareTurnstileChallengeUrl('https://challenges.cloudflare.com/turnstile/v0/api.js')).toBe(true);
  expect(isCloudflareTurnstileChallengeUrl('https://assets.challenges.cloudflare.com/turnstile/v0/api.js')).toBe(true);
  expect(isCloudflareTurnstileChallengeUrl('https://evil.test/challenges.cloudflare.com')).toBe(false);
  expect(isCloudflareTurnstileChallengeUrl('https://challenges.cloudflare.com.evil.test/turnstile/v0/api.js')).toBe(false);
  expect(isCloudflareTurnstileChallengeUrl('javascript:challenges.cloudflare.com')).toBe(false);
  expect(isCloudflareTurnstileChallengeUrl('not a URL')).toBe(false);
});

test('code step stays hidden until the backend reports a verification', async ({ page }) => {
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  await expect(dialog.getByTestId('otp-code-input')).toHaveCount(0);
  await expect(dialog.getByTestId('otp-verify')).toHaveCount(0);
  await expect(dialog.getByTestId('otp-resend')).toHaveCount(0);
  await expect(dialog.getByTestId('call-handoff')).toHaveCount(0);
  const steps = dialog.locator('nav ol li');
  await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
  await expect(steps.nth(1)).not.toHaveAttribute('aria-current', 'step');
  await expect(steps.nth(2)).not.toHaveAttribute('aria-current', 'step');
  await expect(dialog.locator('[role="progressbar"]')).toHaveAttribute('aria-valuenow', '1');
});

test('code actions never fire while verification is unavailable', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    requests.push(request.url());
  });
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  await expect(dialog.getByTestId('otp-code-input')).toHaveCount(0);
  expect(requests.filter((url) => url.includes('demo-verifications'))).toEqual([]);
  expect(requests.filter(isCloudflareTurnstileChallengeUrl)).toEqual([]);
  expect(page.url()).not.toMatch(/[?&](code|otp|token|grant)=/);
  const storage = await page.evaluate(() => ({
    localLength: window.localStorage.length,
    sessionLength: window.sessionStorage.length,
  }));
  expect(storage.localLength).toBe(0);
  expect(storage.sessionLength).toBe(0);
});
