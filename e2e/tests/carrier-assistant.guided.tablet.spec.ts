import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { lastReply, settled, CHOICE, expand, choice, quietNotices, choices } from './assistant.chat.helpers';

/** The carrier's click-first assistant on a tablet (768 × 1024). */

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('Carrier guided assistant on a tablet', () => {
  test('fleet availability lists trucks without sideways scroll', async ({ page }) => {
    await loginUi(page, USERS.carrierTraffic);
    await page.getByTestId('assistant-open').click();
    await expand(page);
    await choice(page, 'Fleet availability').click();
    await settled(page);
    await choices(page).filter({ hasText: 'Trucks' }).click();
    await settled(page);
    await expect(choices(page).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: '../docs/assistant/screenshots/48-carrier-tablet-fleet.png' });
  });
});
