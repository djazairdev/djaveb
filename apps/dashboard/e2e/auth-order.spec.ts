import { expect, request, test } from '@playwright/test';

test('local Better Auth email sign-in opens the dashboard and creates a D1 order', async ({ page }) => {
  test.setTimeout(120_000);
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
  const applicationOrigin = new URL(page.url()).origin;
  const organizationEvents: Array<
    | { type: 'request'; method: string; pathname: string }
    | { type: 'response'; method: string; pathname: string; status: number }
    | { type: 'request-failed'; method: string; pathname: string; failureType: string }
  > = [];
  const clientScriptEvents: Array<{ pathname: string; status?: number; failureType?: string }> = [];
  const applicationPath = (urlValue: string) => {
    const url = new URL(urlValue);
    return url.origin === applicationOrigin && url.pathname.startsWith('/api/')
      ? url.pathname
      : null;
  };
  const sameOriginSourcePath = (urlValue: string) => {
    try {
      const url = new URL(urlValue);
      return url.origin === applicationOrigin ? url.pathname : null;
    } catch {
      return null;
    }
  };
  const errorSourcePath = (error: Error) => {
    const stackLines = error.stack?.split('\n').slice(1) ?? [];
    for (const line of stackLines) {
      const match = line.match(/(https?:\/\/[^\s)]+):(\d+):(\d+)/);
      if (!match) continue;
      const pathname = sameOriginSourcePath(match[1]);
      if (pathname) return `${pathname}:${match[2]}:${match[3]}`;
    }
    return null;
  };
  const runtimeErrors: Array<{ type: 'pageerror' | 'console'; errorType: string; sourcePath: string | null }> = [];
  const mainFrameNavigations: string[] = [];
  let workspaceFormSubmitObserved = false;
  page.on('request', (request) => {
    const pathname = applicationPath(request.url());
    if (pathname) organizationEvents.push({ type: 'request', method: request.method(), pathname });
  });
  page.on('response', (response) => {
    const request = response.request();
    const pathname = applicationPath(request.url());
    if (pathname) organizationEvents.push({ type: 'response', method: request.method(), pathname, status: response.status() });
    if (request.resourceType() !== 'script') return;
    const scriptPath = sameOriginSourcePath(request.url());
    if (scriptPath) clientScriptEvents.push({ pathname: scriptPath, status: response.status() });
  });
  page.on('requestfailed', (request) => {
    const failureText = request.failure()?.errorText ?? '';
    const failureType = failureText.match(/(?:net::)?[A-Z0-9_]+/)?.[0] ?? 'Unknown';
    const pathname = applicationPath(request.url());
    if (pathname) organizationEvents.push({ type: 'request-failed', method: request.method(), pathname, failureType });
    if (request.resourceType() !== 'script') return;
    const scriptPath = sameOriginSourcePath(request.url());
    if (scriptPath) clientScriptEvents.push({ pathname: scriptPath, failureType });
  });
  page.on('pageerror', (error) => {
    runtimeErrors.push({ type: 'pageerror', errorType: error.name, sourcePath: errorSourcePath(error) });
  });
  page.on('console', (message) => {
    if (message.type() === 'info' && message.text() === 'E2E_WORKSPACE_FORM_SUBMIT') {
      workspaceFormSubmitObserved = true;
      return;
    }
    if (message.type() !== 'error') return;
    runtimeErrors.push({
      type: 'console',
      errorType: message.type(),
      sourcePath: sameOriginSourcePath(message.location().url),
    });
  });
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    const pathname = sameOriginSourcePath(frame.url());
    if (pathname) mainFrameNavigations.push(pathname);
  });
  const email = 'founder@example.test';
  const signInForm = page.locator('form:has([name="email"])');
  await signInForm.locator('[name="email"]').fill(email);
  const otpResponsePromise = page.waitForResponse((response) => response.url().includes('/api/auth/email-otp/send-verification-otp'));
  await signInForm.getByRole('button', { name: 'Send sign-in code' }).click();
  const otpResponse = await otpResponsePromise;
  const otpRequestHeaders = await otpResponse.request().allHeaders();
  const applicationUrl = new URL(page.url());
  expect(otpResponse.status(), JSON.stringify({
    matchesApplicationOrigin: otpRequestHeaders.origin === applicationUrl.origin,
    matchesApplicationHost: otpRequestHeaders.host === applicationUrl.host,
    isJson: otpRequestHeaders['content-type']?.toLowerCase().includes('application/json') ?? false,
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
  try {
    await verifyForm.locator('[name="code"]').fill(code);
  } catch {
    throw new Error('Could not enter the local sign-in code.');
  }
  await verifyForm.getByRole('button', { name: 'Verify code' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(email)).toBeVisible();
  await page.waitForLoadState('load');
  expect(
    clientScriptEvents.some(({ status }) => status !== undefined && status >= 200 && status < 300),
    `No successful same-origin client script was observed. Scripts: ${JSON.stringify(clientScriptEvents)}`,
  ).toBe(true);
  const languageSelect = page.locator('header select');
  await expect(languageSelect).toBeVisible();
  let frenchLocaleHydrated = false;
  for (let attempt = 0; attempt < 5 && !frenchLocaleHydrated; attempt += 1) {
    await languageSelect.selectOption('fr');
    try {
      await expect(page.locator('html')).toHaveAttribute('lang', 'fr', { timeout: 2_500 });
      frenchLocaleHydrated = true;
    } catch {
      await languageSelect.selectOption('en');
      try {
        await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 1_000 });
      } catch {
        frenchLocaleHydrated = false;
      }
    }
  }
  if (!frenchLocaleHydrated) {
    const diagnostics = {
      attempts: 5,
      clientScriptEvents,
      runtimeErrors,
      mainFrameNavigations,
      apiEvents: organizationEvents,
    };
    throw new Error(`Client locale hydration did not reach French. Diagnostics: ${JSON.stringify(diagnostics)}`);
  }
  await languageSelect.selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const workspaceForm = page.locator('form:has([name="name"])');
  await workspaceForm.locator('[name="name"]').fill('Local E2E Workspace');
  const createWorkspaceResponsePromise = page.waitForResponse((response) => {
    const pathname = applicationPath(response.url());
    return pathname === '/api/auth/organization/create';
  }, { timeout: 15_000 }).then((response) => ({ response }), () => ({ response: null }));
  const setActiveWorkspaceResponsePromise = Promise.allSettled([
    page.waitForResponse((response) => applicationPath(response.url()) === '/api/auth/organization/set-active'),
  ]);
  const createWorkspaceButton = workspaceForm.getByRole('button', { name: 'Create workspace' });
  await expect(createWorkspaceButton).toBeEnabled();
  await workspaceForm.evaluate((form) => {
    // eslint-disable-next-line no-console -- fixed E2E marker is matched exactly and never logged.
    form.addEventListener('submit', () => console.info('E2E_WORKSPACE_FORM_SUBMIT'), { once: true });
  });
  await createWorkspaceButton.click();

  const createWorkspaceResponseResult = await createWorkspaceResponsePromise;
  if (!createWorkspaceResponseResult.response) {
    const diagnostics = {
      apiEvents: organizationEvents,
      workspaceFormSubmitObserved,
      runtimeErrors,
      mainFrameNavigations,
    };
    throw new Error(`No workspace creation response was observed. Diagnostics: ${JSON.stringify(diagnostics)}`);
  }
  const createWorkspaceResponse = createWorkspaceResponseResult.response;
  const createdWorkspace = await createWorkspaceResponse.json().catch(() => null);
  expect(createWorkspaceResponse.status(), 'Workspace creation returned a non-success status.').toBe(200);
  expect(typeof createdWorkspace?.id, 'Workspace creation response did not include a workspace ID.').toBe('string');

  const [setActiveWorkspaceResponseResult] = await setActiveWorkspaceResponsePromise;
  if (setActiveWorkspaceResponseResult.status === 'rejected') throw setActiveWorkspaceResponseResult.reason;
  const setActiveWorkspaceResponse = setActiveWorkspaceResponseResult.value;
  expect(setActiveWorkspaceResponse.status(), 'Workspace activation returned a non-success status.').toBe(200);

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
