import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { current, pick, replies } from './assistant.menu.helpers';

/** The carrier's click-first assistant on a tablet (768 × 1024). */
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();

test.describe('Carrier guided assistant on a tablet', () => {
  test('fleet availability lists trucks without sideways scroll', async ({ page }) => {
    await loginUi(page, USERS.carrierTraffic);
    await page.getByTestId('assistant-open').click();
    await expect(replies(page).first()).toContainText('What can I help you with today?');
    await pick(page, 'Fleet availability', replies(page).first());
    await pick(page, 'Trucks');
    await expect((await current(page)).getByTestId('assistant-chip').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: '../docs/assistant/screenshots/48-carrier-tablet-fleet.png' });
  });
});
