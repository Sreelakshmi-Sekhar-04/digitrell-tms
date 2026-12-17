import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';

/** The click-first assistant and Book a shipment on a phone (390 × 844): no sideways scroll, tap targets fit. */
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.describe('Guided assistant on a phone', () => {
  test('main options, a guided list and the grouped booking card fit the screen', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await page.getByTestId('assistant-open').click();
    await expect(page.getByTestId('assistant-starter')).toHaveCount(7);
    await noOverflow(page);
    await shot(page, '20-phone-welcome');

    await page.getByTestId('assistant-starter').filter({ hasText: 'Track a shipment' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toBeVisible();
    await noOverflow(page);
    await shot(page, '21-phone-track');

    // The header has no Main menu button any more: typing "menu" shows the menu.
    await page.getByTestId('assistant-input').fill('menu');
    await page.getByTestId('assistant-input').press('Enter');
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: 'Book a shipment' }).click();
    const form = lastReply(page).getByTestId('assistant-form');
    await expect(form).toBeVisible();
    // The method comes first; Broadcast moves on by itself.
    await expect(form.getByTestId('assistant-form-step')).toHaveAttribute('data-step', 'method');
    await noOverflow(page);
    await form.locator('[data-field="sourcingMode"]').getByRole('button', { name: /^Broadcast/ }).click();
    await expect(form.getByTestId('assistant-form-step')).toHaveAttribute('data-step', 'route');
    await form.locator('[data-field="pickup"]').getByTestId('assistant-form-option').first().click();
    await form.locator('[data-field="drop"]').getByTestId('assistant-form-option').first().click();
    // Both places chosen: the card moves on to the trucks that can be booked on this route.
    await expect(form.getByTestId('assistant-form-step')).toHaveAttribute('data-step', 'vehicle');
    const truck = form.locator('[data-field="truckType"]').getByTestId('assistant-form-option').first();
    await expect(truck.or(form.getByTestId('assistant-form-no-truck')).first()).toBeVisible();
    await noOverflow(page);
    if (await truck.count()) {
      await truck.click();
      await expect(form.getByTestId('assistant-form-step')).toHaveAttribute('data-step', 'details');
      await noOverflow(page);
    }
    // Every option is a comfortable tap target.
    const box = (await form.getByTestId('assistant-form-option').first().boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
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
