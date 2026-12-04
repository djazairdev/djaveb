import { expect, request, test, type Page } from '@playwright/test';
import { installLocalTurnstile } from './turnstile-fixture.ts';

test.beforeAll(async () => {
  const context = await request.newContext({ baseURL: 'https://localhost:3011', ignoreHTTPSErrors: true });
  const gateway = await context.post('/__e2e/demo-gateway');
  expect(gateway.ok(), `demo gateway setup: ${gateway.status()} ${await gateway.text()}`).toBe(true);
  await context.dispose();
});

const openModal = async (page: Page, phone = '0550123456') => {
  await installLocalTurnstile(page);
  const reset = await page.request.post('/__e2e/reset-demo-otp');
  expect(reset.ok()).toBe(true);
  await page.goto('/');
  await expect(page.locator('#demo-call-phone')).toBeVisible();
  await expect.poll(async () => {
    await page.getByRole('radio').nth(1).click();
    return page.getByRole('radio').nth(1).getAttribute('aria-checked');
  }, { timeout: 15_000 }).toBe('true');
  await page.getByRole('radio').nth(0).click();
  await page.locator('#demo-call-phone').fill(phone);
  await page.locator('form button[type="submit"]').click();
  const dialog = page.getByTestId('verification-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('turnstile-widget')).toHaveAttribute('data-status', 'verified');
  return dialog;
};

test('local Miniflare Worker verifies a test SMS, confirms the code, and preserves the no-call gate', async ({ page }) => {
  const requests: string[] = [];
  const statusReads: number[] = [];
  page.on('request', (request) => requests.push(`${request.method()} ${new URL(request.url()).pathname}`));
  page.on('request', (request) => {
    if (request.method() === 'GET' && /\/api\/v1\/demo-verifications\/[^/]+$/.test(new URL(request.url()).pathname)) {
      statusReads.push(Date.now());
    }
  });
  const dialog = await openModal(page);
  await expect(dialog.locator('#verify-turnstile')).toHaveAttribute('data-e2e-action', 'demo_phone_verification');
  await dialog.locator('#verify-consent').check();

  const createResponse = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/v1/demo-verifications');
  await dialog.locator('#verify-send').click();
  expect((await createResponse).status()).toBe(201);
  await expect(dialog.getByTestId('otp-code-input')).toBeVisible();
  await expect(dialog.locator('#verify-turnstile')).toHaveAttribute('data-e2e-action', 'demo_phone_verification');
  await expect(dialog.getByTestId('otp-delivery')).toHaveAttribute('data-delivery-state', 'sent', { timeout: 15_000 });
  const readsAfterDelivery = statusReads.length;
  await page.waitForTimeout(5_500);
  expect(statusReads.length - readsAfterDelivery).toBeLessThanOrEqual(2);

  await expect.poll(async () => {
    const response = await page.request.get('/__e2e/demo-otp');
    return response.ok();
  }, { timeout: 15_000 }).toBe(true);
  const otp = await page.request.get('/__e2e/demo-otp').then((response) => response.json() as Promise<{ code: string }>);
  await expect(dialog.getByTestId('turnstile-widget')).toHaveAttribute('data-status', 'verified');
  const confirmation = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/confirm'));
  await dialog.getByTestId('otp-code-input').fill(otp.code);
  expect((await confirmation).ok()).toBe(true);
  await expect(dialog.getByTestId('call-handoff')).toBeVisible();
  await expect(dialog.getByTestId('call-handoff')).toHaveAttribute('data-reason-code', 'CALL_DISPATCH_DISABLED');
  expect(requests.some((request) => /\/(?:calls|call-jobs)(?:\/|$)/.test(request))).toBe(false);
});

test('changing the number invalidates the old request and creates the replacement with a fresh Turnstile token', async ({ page }) => {
  const mutationTokens: string[] = [];
  const createCommands: Array<{ key: string; phone: string }> = [];
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'POST' && pathname.startsWith('/api/v1/demo-verifications')) {
      mutationTokens.push(request.headers()['cf-turnstile-response'] ?? '');
    }
    if (request.method() === 'POST' && pathname === '/api/v1/demo-verifications') {
      const body = request.postDataJSON() as { phone: string };
      createCommands.push({ key: request.headers()['idempotency-key'] ?? '', phone: body.phone });
    }
  });
  const dialog = await openModal(page, '0650123456');
  await dialog.locator('#verify-consent').check();
  await dialog.locator('#verify-send').click();
  await expect(dialog.getByTestId('otp-delivery')).toHaveAttribute('data-delivery-state', 'sent', { timeout: 15_000 });
  await dialog.getByTestId('otp-change-number').click();
  await dialog.locator('#verify-number').fill('0770123456');
  await dialog.locator('#verify-consent').check();

  const invalidation = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/invalidate'));
  const replacement = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/v1/demo-verifications');
  await dialog.locator('#verify-send').click();

  expect((await invalidation).status()).toBe(200);
  expect((await replacement).status()).toBe(201);
  await expect(dialog.getByTestId('otp-delivery')).toHaveAttribute('data-delivery-state', 'sent', { timeout: 15_000 });
  expect(mutationTokens).toHaveLength(3);
  expect(mutationTokens[0]).not.toBe(mutationTokens[1]);
  expect(mutationTokens[1]).not.toBe(mutationTokens[2]);
  expect(createCommands).toHaveLength(2);
  expect(createCommands[0]?.phone).toBe('+213650123456');
  expect(createCommands[1]?.phone).toBe('+213770123456');
  expect(createCommands[1]?.key).not.toBe(createCommands[0]?.key);
  await expect(dialog.locator('#otp-code')).toHaveValue('');
});

test('an ambiguous create response reuses its idempotency key after closing and reopening the modal', async ({ page }) => {
  const dialog = await openModal(page, '0660123456');
  const previousCount = await page.request.get('/__e2e/demo-verification-count').then((response) => response.json() as Promise<{ count: number }>);
  const idempotencyKeys: string[] = [];
  let firstResponse = true;
  await page.route('**/api/v1/demo-verifications', async (route) => {
    idempotencyKeys.push(route.request().headers()['idempotency-key'] ?? '');
    const response = await route.fetch();
    if (firstResponse) {
      firstResponse = false;
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'LOCAL_RESPONSE_DROPPED', message: 'Retry.' } }) });
    } else {
      await route.fulfill({ response });
    }
  });
  await dialog.locator('#verify-consent').check();
  await dialog.locator('#verify-send').click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.getByTestId('verification-close').click();
  await page.locator('form button[type="submit"]').click();
  const reopenedDialog = page.getByTestId('verification-dialog');
  await expect(reopenedDialog.locator('#verify-consent')).toBeChecked();
  await expect(reopenedDialog.getByTestId('turnstile-widget')).toHaveAttribute('data-status', 'verified');
  await reopenedDialog.locator('#verify-send').click();
  await expect(reopenedDialog.getByTestId('otp-code-input')).toBeVisible();
  expect(idempotencyKeys).toHaveLength(2);
  expect(idempotencyKeys[0]).not.toBe('');
  expect(idempotencyKeys[1]).toBe(idempotencyKeys[0]);
  const count = await page.request.get('/__e2e/demo-verification-count').then((response) => response.json() as Promise<{ count: number }>);
  expect(count.count).toBe(previousCount.count + 1);
});

test('public OTP ingress does not expose internal trial or gateway routes', async ({ page }) => {
  await page.goto('/');
  for (const path of ['/api/v1/devices/control', '/api/v1/trial/sms', '/api/v1/devices', '/api/v1/workflow-runs']) {
    const response = await page.request.get(path);
    expect(response.status()).toBe(404);
  }
});
