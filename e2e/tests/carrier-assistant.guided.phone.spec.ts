import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';

/** The carrier's click-first assistant on a phone (390 × 844): no sideways scroll, menu, lists and cards fit. */
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.describe('Carrier guided assistant on a phone', () => {
  test('menu, a shipment list and a shipment card fit the screen', async ({ page }) => {
    await loginUi(page, USERS.carrier);
    await page.getByTestId('assistant-open').click();
    await expect(page.getByTestId('assistant-starter')).toHaveCount(11);
    await noOverflow(page);
    await shot(page, '46-carrier-phone-welcome');

    await page.getByTestId('assistant-starter').filter({ hasText: 'View shipments' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: 'All' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    const first = lastReply(page).getByTestId('assistant-guide-record').first();
    await expect(first).toBeVisible();
    await noOverflow(page);
    await first.click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toBeVisible();
    await noOverflow(page);
    await shot(page, '47-carrier-phone-shipment');
  });
});
