import { USERS, expect, loginUi, test } from './helpers';

test.describe('Chat assistant on a tablet (768 × 1024)', () => {
  test('the assistant opens as a centred modal that fits the screen and a question can be sent', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await page.getByTestId('assistant-open').click();
    const panel = page.getByTestId('assistant-panel');
    await expect(panel).toBeVisible();
    // assistant-panel is the full-screen overlay; its first child is the modal itself.
    const box = (await panel.locator(':scope > div').first().boundingBox())!;
    // A modal with an inset gap, not a side panel: inside the viewport, centred, and no sideways scroll.
    expect(box.width).toBeGreaterThan(400); // a real chat, not a sliver
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(768);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(1024);
    expect(Math.abs(box.x - (768 - (box.x + box.width)))).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.getByTestId('assistant-input').fill('Any approvals waiting for me?');
    await page.getByTestId('assistant-send').click();
    const reply = page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
    await expect(reply).toHaveAttribute('data-status', 'done');
    await expect(reply).toContainText(/approvals? waiting for you|Nothing is waiting for your approval/);
    await expect(reply).not.toContainText('{');
  });
});
