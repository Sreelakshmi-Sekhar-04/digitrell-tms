import { USERS, expect, loginUi, test } from './helpers';

/** The click-first assistant on a tablet (768 × 1024). */
test('guided options and records lay out without sideways scroll on a tablet', async ({ page }) => {
  await loginUi(page, USERS.demoHead);
  await page.getByTestId('assistant-open').click();
  await page.getByTestId('assistant-starter').filter({ hasText: 'View exceptions' }).click();
  const reply = page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
  await expect(reply).toHaveAttribute('data-status', 'done');
  await reply.getByTestId('assistant-guide-option').filter({ hasText: 'Needs action' }).click();
  await expect(page.locator('[data-testid="assistant-message"][data-role="assistant"]').last()).toHaveAttribute('data-status', 'done');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: '../docs/assistant/screenshots/24-tablet-exceptions.png' });
});
