import { expect, type Page } from '@playwright/test';

/** Waits until React hydrates the landing form, detected via the fiber key React attaches to hydrated DOM nodes. */
export const waitForHydration = async (page: Page): Promise<void> => {
  await expect(page.locator('#demo-call-phone')).toBeVisible();
  await expect.poll(async () =>
    page.locator('#demo-call-phone').evaluate((node) =>
      Object.keys(node).some((key) => key.startsWith('__reactFiber')))
  , { timeout: 15_000 }).toBe(true);
};
