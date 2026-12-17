import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';

/** The carrier's click-first assistant on a tablet (768 × 1024). */
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();

test.describe('Carrier guided assistant on a tablet', () => {
  test('fleet availability lists trucks without sideways scroll', async ({ page }) => {
    await loginUi(page, USERS.carrierTraffic);
    await page.getByTestId('assistant-open').click();
    await page.getByTestId('assistant-starter').filter({ hasText: 'Fleet availability' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: 'Trucks' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: '../docs/assistant/screenshots/48-carrier-tablet-fleet.png' });
  });
});
