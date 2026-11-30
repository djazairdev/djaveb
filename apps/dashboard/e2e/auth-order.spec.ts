import { expect, request, test } from '@playwright/test';

test('local Better Auth email sign-in opens the dashboard and creates a D1 order', async ({ page }) => {
  await page.context().addCookies([{ name: 'djaveb.locale', value: 'en', domain: 'localhost', path: '/', secure: true }]);
  await page.addInitScript(() => {
    const localWidget = {
      render: (_container: HTMLElement, options: { callback: (token: string) => void }) => {
        queueMicrotask(() => options.callback('local-e2e-turnstile-token'));
        return 'e2e-widget';
      },
      reset: () => undefined,
      remove: () => undefined,
    };
    Object.defineProperty(window, 'turnstile', { value: localWidget, configurable: true });
  });
  await page.goto('/login');
  const email = 'founder@example.test';
  const signInForm = page.locator('form:has([name="email"])');
  await signInForm.locator('[name="email"]').fill(email);
  const otpResponsePromise = page.waitForResponse((response) => response.url().includes('/api/auth/email-otp/send-verification-otp'));
  await signInForm.getByRole('button', { name: 'Send sign-in code' }).click();
  const otpResponse = await otpResponsePromise;
  const otpRequestHeaders = await otpResponse.request().allHeaders();
  expect(otpResponse.status(), JSON.stringify({
    origin: otpRequestHeaders.origin,
    host: otpRequestHeaders.host,
    contentType: otpRequestHeaders['content-type'],
    hasTurnstileToken: Boolean(otpRequestHeaders['cf-turnstile-response']),
  })).toBe(200);

  let code;
  for (let attempt = 0; attempt < 50 && !code; attempt += 1) {
    const response = await page.request.get('/__e2e/otp');
    if (response.ok()) code = (await response.json()).code;
    else await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
  }
  if (typeof code !== 'string') {
    throw new Error('Local Email Worker did not capture the sign-in code.');
  }
  expect(/^\d{6}$/.test(code), 'Local Email Worker returned an invalid sign-in code.').toBe(true);
  const verifyForm = page.locator('form:has([name="code"])');
  await verifyForm.locator('[name="code"]').fill(code);
  await verifyForm.getByRole('button', { name: 'Verify code' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(email)).toBeVisible();
  const workspaceForm = page.locator('form:has([name="name"])');
  await workspaceForm.locator('[name="name"]').fill('Local E2E Workspace');
  const createWorkspaceResponsePromise = page.waitForResponse((response) => response.url().endsWith('/api/auth/organization/create'));
  const setActiveWorkspaceResponsePromise = Promise.allSettled([
    page.waitForResponse((response) => response.url().endsWith('/api/auth/organization/set-active')),
  ]);
  await workspaceForm.getByRole('button', { name: 'Create workspace' }).click();

  const createWorkspaceResponse = await createWorkspaceResponsePromise;
  const createdWorkspace = await createWorkspaceResponse.json().catch(() => null);
  expect(createWorkspaceResponse.status(), JSON.stringify(createdWorkspace)).toBe(200);
  expect(typeof createdWorkspace?.id, JSON.stringify(createdWorkspace)).toBe('string');

  const [setActiveWorkspaceResponseResult] = await setActiveWorkspaceResponsePromise;
  if (setActiveWorkspaceResponseResult.status === 'rejected') throw setActiveWorkspaceResponseResult.reason;
  const setActiveWorkspaceResponse = setActiveWorkspaceResponseResult.value;
  const setActiveWorkspaceBody = await setActiveWorkspaceResponse.json().catch(() => null);
  expect(setActiveWorkspaceResponse.status(), JSON.stringify(setActiveWorkspaceBody)).toBe(200);

  const sessionResponse = await page.request.get('/api/v1/session');
  const sessionBody = await sessionResponse.json().catch(() => null);
  const sessionSummary = {
    status: sessionResponse.status(),
    error: sessionBody?.error,
    activeOrganizationId: sessionBody?.activeOrganizationId ?? null,
    organizations: Array.isArray(sessionBody?.organizations)
      ? sessionBody.organizations.map(({ id, role }) => ({ id, role }))
      : [],
  };
  expect(sessionResponse.status(), JSON.stringify(sessionSummary)).toBe(200);
  expect(sessionBody?.activeOrganizationId, JSON.stringify(sessionSummary)).toBe(createdWorkspace.id);
  const activeWorkspace = sessionBody.organizations.find(({ id }) => id === createdWorkspace.id);
  expect(activeWorkspace?.role, JSON.stringify(sessionSummary)).toBe('owner');

  const reference = `E2E-${Date.now()}`;
  const form = page.locator('form:has(input[name="reference"])');
  await expect(form).toBeVisible();
  await expect(form.getByRole('button', { name: 'Save synthetic order' })).toBeEnabled();
  await form.locator('[name="reference"]').fill(reference);
  await form.locator('[name="productName"]').fill('Synthetic browser order');
  await form.locator('[name="quantity"]').fill('2');
  await form.locator('[name="totalDzd"]').fill('42.50');
  await form.getByRole('button', { name: 'Save synthetic order' }).click();

  await expect(page.getByText(reference, { exact: true })).toBeVisible();
  await expect(page.getByText('Synthetic order saved. No customer or live order data was used.')).toBeVisible();

  const sessionCookie = (await page.context().cookies('https://localhost:3001'))
    .filter((cookie) => cookie.name.includes('session_token'))
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');
  expect(sessionCookie).not.toBe('');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  const staleClient = await request.newContext({ baseURL: 'https://localhost:3001', ignoreHTTPSErrors: true });
  try {
    const revokedSession = await staleClient.get('/api/v1/session', { headers: { cookie: sessionCookie } });
    expect(revokedSession.status()).toBe(401);
  } finally {
    await staleClient.dispose();
  }
});
