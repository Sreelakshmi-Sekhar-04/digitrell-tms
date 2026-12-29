import { USERS, expect, loginUi, test } from './helpers';

test.describe('Chat assistant on a tablet (768 × 1024)', () => {
  test('the panel opens as a compact window on the right and a question can be sent', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await page.getByTestId('assistant-open').click();
    const panel = page.getByTestId('assistant-panel');
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(480);
    expect(Math.round(box.x + box.width)).toBe(768 - 16); // right side, with a small gap
    expect(box.height).toBeLessThanOrEqual(720); // min(720px, screen - 2rem) since d5e1fea
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.getByTestId('assistant-input').fill('Any approvals waiting for me?');
    await page.getByTestId('assistant-send').click();
    const reply = page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
    await expect(reply).toHaveAttribute('data-status', 'done');
    await expect(reply).toContainText(/approvals? waiting for you|Nothing is waiting for your approval/);
    await expect(reply).not.toContainText('{');
  });
});
