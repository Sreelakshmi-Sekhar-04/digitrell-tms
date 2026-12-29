import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { choice, choices, expand, settled, quietNotices } from './assistant.chat.helpers';

/** The carrier assistant on a phone (390 x 844): the click-first menu fits, taps are 44 px, nothing scrolls sideways. */
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test('carrier menu and a shipment list fit a phone with 44 px options', async ({ page }) => {
  await loginUi(page, USERS.carrier);
  await page.getByTestId('assistant-open').click();
  // Two choices show; the other ten are behind More options.
  await expect(page.getByTestId('assistant-chip')).toHaveCount(2);
  expect((await page.getByTestId('assistant-more').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expand(page);
  await expect(choices(page)).toHaveCount(12);
  await noOverflow(page);
  expect((await page.getByTestId('assistant-chip').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The composer input is 16 px on a touch phone so iOS does not zoom.
  expect(await page.getByTestId('assistant-input').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
  await choice(page, 'View shipments').click();
  await settled(page);
  const o = choices(page).first();
  expect((await o.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await noOverflow(page);
});
