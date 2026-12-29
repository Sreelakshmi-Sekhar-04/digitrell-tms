import type { Page } from '@playwright/test';
import { USERS, expect, test } from './helpers';
import { choose, offered, openAssistant } from './chat.helpers';

/** The carrier's click-first assistant on a tablet (768 × 1024). */

test.describe('Carrier guided assistant on a tablet', () => {
  test('fleet availability lists trucks without sideways scroll', async ({ page }) => {
    await openAssistant(page, USERS.carrierTraffic);
    await choose(page, 'Fleet availability');
    await choose(page, /^Trucks/);
    await expect((await offered(page)).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: '../docs/assistant/screenshots/48-carrier-tablet-fleet.png' });
  });
});
