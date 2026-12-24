import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';

/** The short booking on a touch phone: every question and the card fit, and every choice is easy to tap. */
const SHOTS = '../docs/assistant/screenshots/fast-booking';

const PICKUP = 'Ambattur DC, Chennai';
const DROP = 'Hosur Plant, Bengaluru';

for (const width of [390, 360]) {
  test(`short booking at ${width}px: no sideways scroll, 44px choices`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await loginUi(page, USERS.shipperHead);
    await page.getByTestId('assistant-open').click();
    const panel = page.getByTestId('assistant-panel');
    const reply = () => panel.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
    const wide = () => panel.evaluate((e) => e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > window.innerWidth);
    /** Every button and input of the latest question is at least 44 px tall, and nothing scrolls sideways. */
    const fits = async (name?: string) => {
      const small = await reply()
        .locator('button, a, input, select')
        .evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 44).map((e) => e.textContent?.trim() || e.getAttribute('aria-label')));
      expect(small).toEqual([]);
      expect(await wide()).toBe(false);
      if (name && width === 390) await panel.screenshot({ path: `${SHOTS}/${name}.png` });
    };
    const tap = async (label: string) => {
      const direct = reply().locator(`[data-testid="assistant-chip"][data-value="${label}"]`);
      await expect(reply().getByTestId('assistant-chip').first()).toBeVisible();
      if (await direct.count()) return direct.tap();
      await reply().getByTestId('assistant-more').tap();
      await reply().locator(`[data-testid="assistant-list-option"][data-value="${label}"]`).tap();
    };

    await panel.getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ }).first().tap();
    await expect(reply()).toContainText('Pickup from?');
    await fits('16-phone-pickup');
    await tap(PICKUP);
    await expect(reply()).toContainText('Drop to?');
    await tap(DROP);
    // A route with past bookings shows them as taps; either way the next question is the material.
    await expect(reply()).toContainText(/past trips on this route|Material\?/);
    if (/past trips on this route/.test((await reply().textContent()) ?? '')) {
      await fits('17-phone-route-suggestions');
    }
        await page.getByTestId('assistant-input').fill('Steel parts');
    await page.getByTestId('assistant-input').press('Enter');
    await expect(reply()).toContainText('Weight?');
    await fits('18-phone-weight');
    await tap('10 tonnes');
    await expect(reply()).toContainText('Pickup time?');
    await fits('19-phone-when');
    await reply().getByTestId('assistant-picker-ok').tap(); // the one date and time input: tomorrow 9:00 is filled in
    await expect(page.getByTestId('assistant-action-card')).toBeVisible();
    expect(await wide()).toBe(false);
    if (width === 390) await panel.screenshot({ path: `${SHOTS}/20-phone-card.png` });
    await page.getByTestId('assistant-action-cancel').tap();
    await expect(page.getByTestId('assistant-action-card')).toHaveAttribute('data-status', 'CANCELLED');
  });
}

/** The picker for another date and time is also a full-size control. */
test('another date and time picker is 44px tall on a phone', async ({ page }: { page: Page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await loginUi(page, USERS.shipperHead);
  await page.getByTestId('assistant-open').click();
  const panel = page.getByTestId('assistant-panel');
  const reply = () => panel.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
  await panel.getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ }).first().tap();
  for (const label of [PICKUP, DROP]) {
    await expect(reply().getByTestId('assistant-chip').first()).toBeVisible();
    const direct = reply().locator(`[data-testid="assistant-chip"][data-value="${label}"]`);
    if (await direct.count()) await direct.tap();
    else {
      await reply().getByTestId('assistant-more').tap();
      await reply().locator(`[data-testid="assistant-list-option"][data-value="${label}"]`).tap();
    }
  }
  await expect(reply()).toContainText(/past trips on this route|Material\?/);
  await page.getByTestId('assistant-input').fill('Steel parts');
  await page.getByTestId('assistant-input').press('Enter');
  await page.getByTestId('assistant-input').fill('9 tonnes');
  await page.getByTestId('assistant-input').press('Enter');
  await expect(reply()).toContainText('Pickup time?');
  // One date and time input and no suggestions; the composer still says what can be typed. Fits 44px, nothing scrolls sideways.
  await expect(reply().getByTestId('assistant-chip')).toHaveCount(0);
  await expect(reply().locator('input, select')).toHaveCount(1);
  await expect(reply().getByLabel('Pickup date and time')).toBeVisible();
  for (const el of [reply().getByLabel('Pickup date and time'), reply().getByTestId('assistant-picker-ok')])
    expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.getByTestId('assistant-input').getAttribute('placeholder')).toBe('Type a date and time, e.g. tomorrow 4 pm');
  expect((await page.getByTestId('assistant-input').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await panel.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(false);
});

/** A typed place with no match and the new-address form on a phone: big enough to tap, nothing scrolls sideways, the server's words sit beside the fields. */
for (const width of [390, 360]) {
  test(`typed place, no match, new address at ${width}px: 44px controls, no sideways scroll`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await loginUi(page, USERS.shipperHead);
    await page.getByTestId('assistant-open').click();
    const panel = page.getByTestId('assistant-panel');
    const reply = () => panel.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
    const wide = () => panel.evaluate((e) => e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > window.innerWidth);
    const fits = async (name?: string) => {
      const small = await reply()
        .locator('button, a, input')
        .evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 44).map((e) => e.textContent?.trim() || e.getAttribute('aria-label')));
      expect(small).toEqual([]);
      expect(await wide()).toBe(false);
      if (name && width === 390) await panel.screenshot({ path: `${SHOTS}/${name}.png` });
    };
    const name = `Phone Yard ${width} ${Date.now().toString(36)}`;
    await panel.getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ }).first().tap();
    await expect(reply()).toContainText('Pickup from?');
    await expect(reply().locator('input, select')).toHaveCount(0);
    await fits('28-phone-place-question');
    await page.getByTestId('assistant-input').fill(name);
    await page.getByTestId('assistant-input').press('Enter');
    await expect(reply()).toContainText('No saved address matches');
    await fits();
    await reply().locator('[data-testid="assistant-chip"][data-value="Add as a new address"]').tap();
    const form = reply().getByTestId('assistant-new-address');
    await expect(form).toBeVisible();
    await form.getByTestId('new-address-save').tap();
    await expect(form.getByTestId('new-address-city-error')).toBeVisible();
    await fits('29-phone-new-address');
    await form.getByLabel('City').fill('Chennai');
    await form.getByLabel('Street').fill('Test road');
    await form.getByLabel('Company').fill('Phone Traders');
    await form.getByLabel('State').selectOption('Tamil Nadu');
    await form.getByLabel('PIN code').fill('600058');
    await form.getByTestId('new-address-save').tap();
    await expect(reply()).toContainText('Drop to?');
    await fits();
  });
}
