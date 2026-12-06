import { USERS, expect, loginUi, test } from './helpers';

test.describe('Chat assistant on a phone (390 × 844)', () => {
  test('the panel opens full-screen and a question can be sent', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await page.getByTestId('assistant-open').click();
    const panel = page.getByTestId('assistant-panel');
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(Math.round(box.width)).toBe(390);
    expect(Math.round(box.height)).toBe(844);

    await page.getByTestId('assistant-starter').first().click();
    const reply = page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
    await expect(reply).toHaveAttribute('data-status', 'done');
    await expect(page.getByTestId('assistant-input')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
