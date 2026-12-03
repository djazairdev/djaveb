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

test('modal identifies number, template, language, consent, and charges with a four-step indicator', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    requests.push(`${request.method()} ${request.url()}`);
  });
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog.locator('#verify-dialog-title')).toBeFocused();
  await expect(dialog.locator('#verify-number')).toHaveValue('550123456');
  await expect(dialog.locator('#verify-number-summary')).toContainText('+213550123456');
  await expect(dialog.locator('dl')).toContainText(/تأكيد الطلب|Confirmation de commande|Order confirmation/);
  await expect(dialog.locator('#verify-consent')).not.toBeChecked();
  await expect(dialog.locator('label[for="verify-consent"]')).not.toHaveText('');
  await expect(dialog.locator('#verify-carrier-charges')).not.toHaveText('');
  const steps = dialog.locator('nav ol li');
  await expect(steps).toHaveCount(4);
  await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
  await expect(steps.nth(1)).not.toHaveAttribute('aria-current', 'step');
  const progressbar = dialog.locator('[role="progressbar"]');
  await expect(progressbar).toHaveAttribute('aria-valuenow', '1');
  await expect(progressbar).toHaveAttribute('aria-valuemax', '4');
  await expect(page.locator('body')).not.toContainText(/code sent|OTP sent|رمز التحقق أُرسل/);
  expect(requests.filter((entry) => entry.startsWith('POST'))).toEqual([]);
});

test('modal closes from every affordance and returns focus to the submit button', async ({ page }) => {
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  const submit = page.locator('form button[type="submit"]');
  await page.getByTestId('verification-close').click();
  await expect(dialog).toHaveCount(0);
  await expect(submit).toBeFocused();

  await submit.click();
  await expect(dialog).toBeVisible();
  await dialog.locator('#verify-cancel').click();
  await expect(dialog).toHaveCount(0);
  await expect(submit).toBeFocused();

  await submit.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(submit).toBeFocused();

  await submit.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(dialog).toHaveCount(0);
  await expect(submit).toBeFocused();
});

test('changed destination revalidates and keeps the draft across close and reopen', async ({ page }) => {
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  await dialog.locator('#verify-consent').check();
  await dialog.locator('#verify-number').fill('+213770123456');
  await expect(dialog.locator('#verify-number-summary')).toContainText('+213770123456');
  await expect(dialog.locator('#verify-send')).toBeEnabled();
  await dialog.locator('#verify-number').fill('0412345678');
  await dialog.locator('#verify-number').blur();
  await expect(dialog.locator('#verify-number-error')).toBeVisible();
  await expect(dialog.locator('#verify-number')).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.locator('#verify-send')).toBeEnabled();
  await dialog.locator('#verify-number').fill('+213650123456');
  await expect(dialog.locator('#verify-number-error')).toHaveCount(0);
  await expect(dialog.locator('#verify-number-summary')).toContainText('+213650123456');
  await page.getByTestId('verification-close').click();
  await page.locator('form button[type="submit"]').click();
  await expect(dialog.locator('#verify-number')).toHaveValue('650123456');
  await expect(dialog.locator('#verify-consent')).toBeChecked();
  await page.keyboard.press('Escape');
  await page.locator('#demo-call-phone').fill('0770123456');
  await page.locator('form button[type="submit"]').click();
  await expect(dialog.locator('#verify-number')).toHaveValue('770123456');
  await expect(dialog.locator('#verify-consent')).not.toBeChecked();
});

test('send validates consent, the number, and the security check without any request', async ({ page }) => {
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  const send = dialog.locator('#verify-send');
  await expect(send).toBeEnabled();
  await dialog.locator('#verify-consent').check();
  await expect(send).toBeEnabled();
  await dialog.locator('#verify-consent').uncheck();
  await expect(send).toBeEnabled();
  await expect(dialog.locator('#verify-consent-error')).toHaveCount(0);
  const requests: string[] = [];
  page.on('request', (request) => {
    requests.push(`${request.method()} ${request.url()}`);
  });
  await dialog.locator('#verify-number').focus();
  await page.keyboard.press('Enter');
  await expect(dialog.locator('#verify-consent-error')).toBeVisible();
  await expect(page.getByTestId('verification-dialog')).toBeVisible();
  await expect(send).toBeEnabled();
  expect(requests.filter((entry) => entry.startsWith('POST'))).toEqual([]);
});

test('blocked submit announces the consent error and moves focus without any request', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    requests.push(`${request.method()} ${request.url()}`);
  });
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  const send = dialog.locator('#verify-send');
  await expect(dialog.locator('#verify-consent-error')).toHaveCount(0);
  await send.click();
  await expect(dialog.locator('#verify-consent-error')).toBeVisible();
  await expect(dialog.locator('#verify-consent-error')).toHaveAttribute('role', 'alert');
  await expect(dialog.locator('#verify-consent-error')).not.toHaveText('');
  await expect(dialog.locator('#verify-consent')).toBeFocused();
  await expect(send).toBeEnabled();
  await dialog.locator('#verify-consent').check();
  await expect(dialog.locator('#verify-consent-error')).toHaveCount(0);
  await dialog.locator('#verify-number').fill('0412345678');
  await send.click();
  await expect(dialog.locator('#verify-number-error')).toBeVisible();
  await expect(dialog.locator('#verify-number')).toBeFocused();
  await expect(send).toBeEnabled();
  expect(requests.filter((entry) => entry.startsWith('POST'))).toEqual([]);
});

test('security check uses the API-provided site key without contacting the real challenge in the local fixture', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    requests.push(request.url());
  });
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  const widget = dialog.getByTestId('turnstile-widget');
  await expect(widget).toHaveAttribute('data-status', 'verified');
  await expect(dialog.locator('#verify-turnstile-title')).not.toHaveText('');
  await expect(widget).toBeVisible();
  expect(requests.filter(isCloudflareTurnstileChallengeUrl)).toEqual([]);
  expect(requests.filter((url) => url.includes('demo-verifications'))).toEqual([]);
});

test('keyboard focus stays trapped inside the dialog', async ({ page }) => {
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  const close = page.getByTestId('verification-close');
  const send = dialog.locator('#verify-send');
  await close.focus();
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(send).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await send.focus();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
});

test('modal localizes across ar, fr, and en with matching direction', async ({ page }) => {
  const cases: Array<{ locale: string; dir: string; title: RegExp }> = [
    { locale: 'ar', dir: 'rtl', title: /تأكيد المكالمة التجريبية/ },
    { locale: 'fr', dir: 'ltr', title: /Confirmer l’appel démo/ },
    { locale: 'en', dir: 'ltr', title: /Confirm your demo call/ },
  ];
  for (const { locale, dir, title } of cases) {
    await page.context().clearCookies();
    await page.context().addCookies([{ name: 'djaveb.locale', value: locale, domain: 'localhost', path: '/' }]);
    await openModal(page);
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.getByTestId('verification-dialog').locator('#verify-dialog-title')).toHaveText(title);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('verification-dialog')).toHaveCount(0);
  }
});

test('modal fills the viewport at 390px without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openModal(page);
  const animation = await page.getByTestId('verification-dialog').evaluate((node) => getComputedStyle(node).animationName);
  expect(animation).toBe('none');
  const box = await page.getByTestId('verification-dialog').boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(box.x).toBeLessThanOrEqual(1);
    expect(box.width).toBeGreaterThanOrEqual(389);
    expect(box.height).toBeGreaterThanOrEqual(840);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('verification flow persists nothing to browser storage', async ({ page }) => {
  await openModal(page);
  const dialog = page.getByTestId('verification-dialog');
  await dialog.locator('#verify-number').fill('+213770123456');
  await dialog.locator('#verify-consent').check();
  const storage = await page.evaluate(() => ({
    localLength: window.localStorage.length,
    sessionLength: window.sessionStorage.length,
    localKeys: Object.keys(window.localStorage),
  }));
  expect(storage.localLength).toBe(0);
  expect(storage.sessionLength).toBe(0);
  expect(storage.localKeys).toEqual([]);
});
