import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { choices, current, pick, replies } from './assistant.menu.helpers';

/** The carrier's click-first assistant on a phone (390 × 844): no sideways scroll, menu, lists and cards fit. */
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.describe('Carrier guided assistant on a phone', () => {
  test('menu, a shipment list and a shipment card fit the screen', async ({ page }) => {
    await loginUi(page, USERS.carrier);
    await page.getByTestId('assistant-open').click();
    await expect(replies(page).first()).toContainText('What can I help you with today?');
    await noOverflow(page);
    expect(await choices(page, replies(page).first())).toHaveLength(11);
    await noOverflow(page);
    await shot(page, '46-carrier-phone-welcome');

    await pick(page, 'View shipments', replies(page).first());
    await pick(page, 'All');
    const first = (await current(page)).getByTestId('assistant-chip').first();
    await expect(first).toBeVisible();
    await noOverflow(page);
    await first.click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toBeVisible();
    await noOverflow(page);
    await shot(page, '47-carrier-phone-shipment');
  });
});
