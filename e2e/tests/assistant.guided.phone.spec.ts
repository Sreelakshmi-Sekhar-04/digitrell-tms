import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { choose, lastReply, mainMenu, openAssistant } from './chat.helpers';
import { pickPlace } from './booking.form.helpers';

/** The click-first assistant and Book a shipment on a phone (390 × 844): no sideways scroll, tap targets fit. */
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.describe('Guided assistant on a phone', () => {
  test('main options, a guided list and the first booking question fit the screen', async ({ page }) => {
    await openAssistant(page, USERS.demoHead);
    await expect(page.getByTestId('assistant-chip')).toHaveCount(2); // two choices, the rest behind More options
    await noOverflow(page);
    await shot(page, '20-phone-welcome');

    await choose(page, 'Track a shipment');
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: /SH-\d+/ }).first()).toBeVisible();
    await noOverflow(page);
    await shot(page, '21-phone-track');

    await mainMenu(page);
    await choose(page, 'Book a shipment');
    await noOverflow(page);
    // Every option is a comfortable tap target.
    const options = lastReply(page).getByTestId('assistant-chip').or(lastReply(page).getByTestId('assistant-more'));
    await expect(options.first()).toBeVisible();
    for (const h of await options.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
    // Phone is full screen, with the 16 px input that stops iOS zooming and 44 px menu options.
    const panelBox = (await page.getByTestId('assistant-panel').boundingBox())!;
    expect(panelBox.width).toBeGreaterThanOrEqual(389);
    expect(await page.getByTestId('assistant-input').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
    await shot(page, '22-phone-booking-schedule');
  });

  test('the Book a shipment page groups and one-tap days fit the screen', async ({ page }) => {
    await loginUi(page, USERS.demoHead, '/shipments/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    // Method first: one group until a method is chosen; then the route, the suggested trucks and the details follow.
    await expect(page.getByTestId('booking-group')).toHaveCount(1);
    await page.getByRole('radio', { name: /^Broadcast/ }).check();
    await pickPlace(page, 'Pickup', 'Sriperumbudur Plant, Chennai');
    await pickPlace(page, 'Delivery', 'Whitefield DC, Bengaluru');
    await expect(page.getByTestId('booking-group')).toHaveCount(3);
    await page.getByTestId('truck-suggestion').first().click();
    await expect(page.getByTestId('booking-group')).toHaveCount(4);
    await page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' }).click();
    await expect(page.getByTestId('booking-time-pick').first()).toBeVisible();
    await noOverflow(page);
    await shot(page, '23-phone-booking-page');
  });
});
