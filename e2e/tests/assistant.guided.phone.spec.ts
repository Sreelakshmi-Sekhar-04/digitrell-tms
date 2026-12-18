import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { choices, current, pick, replies, typeMenu } from './assistant.menu.helpers';

/** The click-first assistant and Book a shipment on a phone (390 × 844): no sideways scroll, tap targets fit. */
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.describe('Guided assistant on a phone', () => {
  test('main options, a guided list and the booking questions fit the screen', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await page.getByTestId('assistant-open').click();
    await expect(replies(page).first()).toContainText('What can I help you with today?');
    // Two choices show; the other five are under More options.
    await expect(replies(page).first().getByTestId('assistant-chip')).toHaveCount(2);
    await noOverflow(page);
    // A choice is a comfortable tap target on touch (36 px pills).
    expect((await replies(page).first().getByTestId('assistant-chip').first().boundingBox())!.height).toBeGreaterThanOrEqual(36);
    await shot(page, '20-phone-welcome');
    expect(await choices(page, replies(page).first())).toHaveLength(7);
    await noOverflow(page);

    await pick(page, 'Track a shipment', replies(page).first());
    const records = await current(page);
    await expect(records.getByTestId('assistant-chip').first()).toBeVisible();
    expect((await records.getByTestId('assistant-chip').first().boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await noOverflow(page);
    await shot(page, '21-phone-track');

    // The header has no Main menu button: typing "menu" shows the menu.
    await typeMenu(page);
    await pick(page, 'Book a shipment');
    // With history the suggestions come first; New shipment goes on to the mode choice, then the route questions.
    const mode = page.getByTestId('assistant-mode-choice').last();
    const newShipment = (await current(page)).getByTestId('assistant-chip').filter({ hasText: 'New shipment' });
    await expect(mode.or(newShipment).first()).toBeVisible();
    await noOverflow(page);
    if (await newShipment.count()) await newShipment.click();
    await expect(mode).toBeVisible();
    await noOverflow(page);
    await mode.getByTestId('assistant-chip').filter({ hasText: /^Broadcast Booking/ }).click();
    const route = page.locator('[data-testid="assistant-group"][data-group="trip"]:not([aria-disabled="true"])').last();
    await expect(route).toBeVisible();
    await noOverflow(page);
    for (const id of ['assistant-route-pickup', 'assistant-route-drop']) expect((await route.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(36);
    // Phone is full screen, with the 16 px input that stops iOS zooming.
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
    await page.getByLabel(/^Pickup( \*)?$/).selectOption({ label: 'Sriperumbudur Plant, Chennai' });
    await page.getByLabel(/^Drop( \*)?$/).selectOption({ label: 'Whitefield DC, Bengaluru' });
    await expect(page.getByTestId('booking-group')).toHaveCount(3);
    await page.getByTestId('truck-suggestion').first().click();
    await expect(page.getByTestId('booking-group')).toHaveCount(4);
    await page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' }).click();
    await expect(page.getByTestId('booking-time-pick').first()).toBeVisible();
    await noOverflow(page);
    await shot(page, '23-phone-booking-page');
  });
});
