import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { choices, current, pick, replies } from './assistant.menu.helpers';

/** The carrier assistant on a phone (390 x 844): the click-first menu fits, taps are 36+ px, nothing scrolls sideways. */
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('carrier menu and a shipment list fit a phone with comfortable tap targets', async ({ page }) => {
  await loginUi(page, USERS.carrier);
  await page.getByTestId('assistant-open').click();
  await expect(replies(page).first()).toContainText('What can I help you with today?');
  await noOverflow(page);
  expect((await replies(page).first().getByTestId('assistant-chip').first().boundingBox())!.height).toBeGreaterThanOrEqual(36);
  // The composer input is 16 px on a touch phone so iOS does not zoom.
  expect(await page.getByTestId('assistant-input').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
  expect(await choices(page, replies(page).first())).toHaveLength(11);
  await noOverflow(page);
  await pick(page, 'View shipments', replies(page).first());
  const o = (await current(page)).getByTestId('assistant-chip').first();
  await expect(o).toBeVisible();
  expect((await o.boundingBox())!.height).toBeGreaterThanOrEqual(36);
  await noOverflow(page);
});
