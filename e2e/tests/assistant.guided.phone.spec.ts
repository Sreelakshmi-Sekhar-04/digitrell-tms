import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { choice, choices, settled, quietNotices } from './assistant.chat.helpers';

/** The click-first assistant and Book a shipment on a phone (390 × 844): no sideways scroll, tap targets fit. */
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('Guided assistant on a phone', () => {
  test('main options and a guided list fit the screen (booking on a phone: assistant.quick-booking.phone)', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await page.getByTestId('assistant-open').click();
    // Two choices show; the rest are behind More options.
    await expect(page.getByTestId('assistant-chip')).toHaveCount(2);
    expect((await page.getByTestId('assistant-more').boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await noOverflow(page);
    await shot(page, '20-phone-welcome');

    await page.getByTestId('assistant-chip').filter({ hasText: 'Track a shipment' }).click();
    await settled(page);
    await expect(choice(page, /SH-\d+/).first()).toBeVisible();
    await noOverflow(page);
    await shot(page, '21-phone-track');

    await page.getByTestId('assistant-menu').click();
    await settled(page);
    await expect(choices(page)).toHaveCount(7);
    // Every menu choice is a comfortable tap target.
    for (const c of await choices(page).all()) expect((await c.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await noOverflow(page);
    // Phone is full screen, with the 16 px input that stops iOS zooming.
    const panelBox = (await page.getByTestId('assistant-panel').boundingBox())!;
    expect(panelBox.width).toBeGreaterThanOrEqual(389);
    expect(await page.getByTestId('assistant-input').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
  });

  test('the Book a shipment page groups and one-tap days fit the screen', async ({ page }) => {
    await loginUi(page, USERS.demoHead, '/shipments/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    // Method first: one group until a method is chosen; then the route, the suggested trucks and the details follow.
    await expect(page.getByTestId('booking-group')).toHaveCount(1);
    await page.getByRole('radio', { name: /^Broadcast/ }).check();
    await page.getByLabel(/^Pickup( \*)?$/).selectOption({ label: 'Sriperumbudur Plant, Chennai' });
    await page.getByLabel(/^Delivery( \*)?$/).selectOption({ label: 'Whitefield DC, Bengaluru' });
    await expect(page.getByTestId('booking-group')).toHaveCount(3);
    await page.getByTestId('truck-suggestion').first().click();
    await expect(page.getByTestId('booking-group')).toHaveCount(4);
    await page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' }).click();
    await expect(page.getByTestId('booking-time-pick').first()).toBeVisible();
    await noOverflow(page);
    await shot(page, '23-phone-booking-page');
  });
});
