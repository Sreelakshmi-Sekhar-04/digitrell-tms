import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { lastReply, settled, CHOICE, expand, choices, choice, quietNotices } from './assistant.chat.helpers';

/** The carrier's click-first assistant on a phone (390 × 844): no sideways scroll, menu, lists and cards fit. */
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('Carrier guided assistant on a phone', () => {
  test('menu, a shipment list and a shipment card fit the screen', async ({ page }) => {
    await loginUi(page, USERS.carrier);
    await page.getByTestId('assistant-open').click();
    await expand(page);
    await expect(choices(page)).toHaveCount(12);
    await noOverflow(page);
    await shot(page, '46-carrier-phone-welcome');

    await choice(page, 'View shipments').click();
    await settled(page);
    await choices(page).filter({ hasText: 'All' }).click();
    await settled(page);
    const first = choices(page).first();
    await expect(first).toBeVisible();
    await noOverflow(page);
    await first.click();
    await settled(page);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toBeVisible();
    await noOverflow(page);
    await shot(page, '47-carrier-phone-shipment');
  });
});
