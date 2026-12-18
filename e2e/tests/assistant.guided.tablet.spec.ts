import { USERS, expect, loginUi, test } from './helpers';
import { current, lastReply, pick, replies } from './assistant.menu.helpers';

/** The click-first assistant on a tablet (768 × 1024). */
test('guided options and records lay out without sideways scroll on a tablet', async ({ page }) => {
  await loginUi(page, USERS.demoHead);
  await page.getByTestId('assistant-open').click();
  await expect(replies(page).first()).toContainText('What can I help you with today?');
  await pick(page, 'View exceptions', replies(page).first());
  expect(await current(page)).toBeTruthy();
  await pick(page, 'Needs action');
  await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: '../docs/assistant/screenshots/24-tablet-exceptions.png' });
});
