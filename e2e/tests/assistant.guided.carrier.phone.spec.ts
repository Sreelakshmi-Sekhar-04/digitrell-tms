import type { Page } from '@playwright/test';
import { USERS, expect, test } from './helpers';
import { choose, lastReply, openAssistant } from './chat.helpers';

/** The carrier assistant on a phone (390 x 844): the click-first menu fits, taps are 44 px, nothing scrolls sideways. */
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('carrier menu and a shipment list fit a phone with 44 px options', async ({ page }) => {
  await openAssistant(page, USERS.carrier);
  await expect(page.getByTestId('assistant-chip')).toHaveCount(2); // two choices, the rest behind More options
  await noOverflow(page);
  expect((await page.getByTestId('assistant-chip').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The composer input is 16 px on a touch phone so iOS does not zoom.
  expect(await page.getByTestId('assistant-input').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
  expect((await page.getByTestId('assistant-more').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await choose(page, 'View shipments');
  const o = lastReply(page).getByTestId('assistant-chip').first();
  expect((await o.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await noOverflow(page);
});
