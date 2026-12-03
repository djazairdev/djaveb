import { expect, test, type Page } from '@playwright/test';

const waitForDemoForm = async (page: Page) => {
  await expect(page.locator('#demo-call-phone')).toBeVisible();
  await expect.poll(async () => {
    await page.getByRole('radio').nth(1).click();
    return page.getByRole('radio').nth(1).getAttribute('aria-checked');
  }, { timeout: 15_000 }).toBe('true');
  await page.getByRole('radio').nth(0).click();
  await expect(page.getByRole('radio').nth(0)).toHaveAttribute('aria-checked', 'true');
};

test('landing page renders the hero and logo without a header', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('h1')).not.toHaveText('');
  await expect(page.locator('header')).toHaveCount(0);
  await expect(page.getByAltText('Djaveb').first()).toBeVisible();
});

test('about page renders from the landing hero link', async ({ page }) => {
  await page.goto('/');
  await page.locator('a[href="/about"]').first().click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.locator('main p').first()).not.toHaveText('');
});

test('demo call form shows unavailable inline notice and a single phone field', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#demo-call-phone')).toHaveCount(1);
  await expect(page.locator('form')).toHaveCount(1);
  await expect(page.locator('form').getByText(/غير متاحة بعد|not yet available|pas encore disponibles/).first()).toBeVisible();
  await expect(page.locator('[role="status"]')).toHaveCount(0);
  await expect(page.getByRole('radio')).toHaveCount(3);
  await expect(page.locator('#demo-call-type option')).toHaveCount(1);
});

test('demo call valid phone variants open the confirmation modal without a network request', async ({ page }) => {
  const variants: Array<[string, string, string]> = [
    ['0550123456', '550123456', '+213550123456'],
    ['+213 550 12 34 56', '550123456', '+213550123456'],
    ['00213650123456', '650123456', '+213650123456'],
    ['٠٦٥٠١٢٣٤٥٦', '650123456', '+213650123456'],
  ];
  for (const [phone, national, normalized] of variants) {
    await page.goto('/');
    await waitForDemoForm(page);
    const requests: string[] = [];
    const listener = (request: { method: () => string; url: () => string }) => {
      requests.push(`${request.method()} ${request.url()}`);
    };
    page.on('request', listener);
    await page.locator('#demo-call-phone').fill(phone);
    await page.locator('form button[type="submit"]').click();
    const dialog = page.getByTestId('verification-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('#verify-number')).toHaveValue(national);
    await expect(dialog.locator('#verify-number-summary')).toContainText(normalized);
    await expect(page.locator('body')).not.toContainText(/call placed successfully|تم إجراء المكالمة بنجاح|appel passé avec succès/);
    await page.waitForTimeout(400);
    const posts = requests.filter((entry) => entry.startsWith('POST'));
    page.off('request', listener);
    expect(posts).toEqual([]);
    await page.getByTestId('verification-close').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#demo-call-phone')).toHaveValue(phone);
  }
});

test('demo call invalid phones show field errors and never open the modal', async ({ page }) => {
  const invalidPhones = ['0412345678', '055012345', '+33612345678'];
  for (const phone of invalidPhones) {
    await page.goto('/');
    await waitForDemoForm(page);
    await page.locator('#demo-call-phone').fill(phone);
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('#demo-call-phone-error')).toBeVisible();
    await expect(page.locator('[role="status"]')).toHaveCount(0);
    await expect(page.getByTestId('verification-dialog')).toHaveCount(0);
    await expect(page.locator('#demo-call-phone')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#demo-call-phone')).toBeFocused();
  }
});

test('demo call form opens the modal directly with consent collected inside', async ({ page }) => {
  await page.goto('/');
  await waitForDemoForm(page);
  await expect(page.locator('#demo-call-consent')).toHaveCount(0);
  await page.locator('#demo-call-phone').fill('0550123456');
  await page.locator('form button[type="submit"]').click();
  const dialog = page.getByTestId('verification-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#verify-consent')).toBeVisible();
  await expect(dialog.locator('#verify-send')).toBeEnabled();
});

test('demo call language radiogroup supports arrow-key selection', async ({ page }) => {
  await page.goto('/');
  await waitForDemoForm(page);
  const radios = page.getByRole('radio');
  await radios.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(radios.nth(1)).toHaveAttribute('aria-checked', 'true');
  await expect(radios.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(radios.nth(2)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(radios.nth(1)).toHaveAttribute('aria-checked', 'true');
});

test('demo call form overlays the phone on desktop and stacks as a card at 390px without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const stageBox = await page.locator('section img').first().boundingBox();
  const formBox = await page.locator('form').boundingBox();
  expect(stageBox).not.toBeNull();
  expect(formBox).not.toBeNull();
  if (stageBox && formBox) {
    expect(formBox.x).toBeGreaterThan(stageBox.x);
    expect(formBox.x + formBox.width).toBeLessThan(stageBox.x + stageBox.width);
    expect(formBox.y).toBeGreaterThan(stageBox.y);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#demo-call-phone')).toBeVisible();
  await expect(page.locator('form')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const mobileFormBox = await page.locator('form').boundingBox();
  const mobileStageBox = await page.locator('section img').first().boundingBox();
  expect(mobileFormBox).not.toBeNull();
  expect(mobileStageBox).not.toBeNull();
  if (mobileFormBox && mobileStageBox) {
    expect(mobileFormBox.y).toBeGreaterThanOrEqual(mobileStageBox.y + mobileStageBox.height - 4);
  }
});
