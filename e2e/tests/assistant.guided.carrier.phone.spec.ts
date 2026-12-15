import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';

/** The carrier assistant on a phone (390 x 844): the click-first menu fits, taps are 44 px, nothing scrolls sideways. */
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('carrier menu and a shipment list fit a phone with 44 px options', async ({ page }) => {
  await loginUi(page, USERS.carrier);
  await page.getByTestId('assistant-open').click();
  await expect(page.getByTestId('assistant-starter')).toHaveCount(11);
  await noOverflow(page);
  expect((await page.getByTestId('assistant-starter').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The composer input is 16 px on a touch phone so iOS does not zoom.
  expect(await page.getByTestId('assistant-input').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
  await page.getByTestId('assistant-starter').filter({ hasText: 'View shipments' }).click();
  await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
  const o = lastReply(page).getByTestId('assistant-guide-option').first();
  expect((await o.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await noOverflow(page);
});
