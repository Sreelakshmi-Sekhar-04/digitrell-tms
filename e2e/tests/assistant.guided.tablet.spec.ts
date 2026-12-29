import { USERS, expect, test } from './helpers';
import { choose, lastReply, openAssistant } from './chat.helpers';

/** The click-first assistant on a tablet (768 × 1024). */
test('guided options and records lay out without sideways scroll on a tablet', async ({ page }) => {
  await openAssistant(page, USERS.demoHead);
  await choose(page, 'View exceptions');
  await choose(page, /^Needs action/);
  await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: '../docs/assistant/screenshots/24-tablet-exceptions.png' });
});
