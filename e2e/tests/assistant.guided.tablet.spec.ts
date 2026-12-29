import { USERS, expect, loginUi, test } from './helpers';
import { choice, expand, settled, quietNotices } from './assistant.chat.helpers';

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

/** The click-first assistant on a tablet (768 × 1024). */
test('guided options and records lay out without sideways scroll on a tablet', async ({ page }) => {
  await loginUi(page, USERS.demoHead);
  await page.getByTestId('assistant-open').click();
  await expand(page);
  await choice(page, 'View exceptions').click();
  await settled(page);
  await choice(page, 'Needs action').click();
  await settled(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: '../docs/assistant/screenshots/24-tablet-exceptions.png' });
});
