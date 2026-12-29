import path from 'path';
import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { chooseMethod, chooseRoute, field, fillDetails, openBooking, pickTruck, tickContract } from './booking.form.helpers';
import { bookPune, refs, shipperHead, tomorrow } from './trips.helpers';

/** The shipper's expected delivery time: booking page, shipment page with its edit drawer, and the chat card. */
const SHOTS = path.join(__dirname, '..', '..', 'docs', 'shipper', 'screenshots', 'delivery-time');
const plus = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const expected = (page: Page) => field(page, 'Expected delivery');
const FIELD_VALUE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

test.describe('Expected delivery time (screens)', () => {
  test('booking page: suggested, follows the pickup until typed, server error on the field, kept in the draft, shown in the review', async ({ page }) => {
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await pickTruck(page);
    await fillDetails(page);
    await tickContract(page, 'Kaveri');

    await expect(expected(page)).toHaveValue(FIELD_VALUE);
    const first = await expected(page).inputValue();
    await expect(page.getByText('Suggested. Change it')).toBeVisible();
    // It follows the pickup while untouched.
    await field(page, 'Pickup date').fill(plus(tomorrow(), 3));
    await expect(expected(page)).not.toHaveValue(first);
    await expect.poll(async () => (await expected(page).inputValue()) > plus(tomorrow(), 3)).toBe(true);

    // The shipper's own time stays, and a time before the pickup is refused on the field.
    await expected(page).fill(`${tomorrow()}T10:00`);
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByText(/Expected delivery must be after/).first()).toBeVisible();
    const own = `${plus(tomorrow(), 6)}T15:30`;
    await expected(page).fill(own);
    await field(page, 'Pickup date').fill(plus(tomorrow(), 4));
    await expect(expected(page)).toHaveValue(own);
    await expect(page.getByRole('button', { name: 'Use the suggested time' })).toBeVisible();

    await page.reload();
    await expect(expected(page)).toHaveValue(own);
    await page.screenshot({ path: path.join(SHOTS, 'booking-form.png'), fullPage: true });
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByTestId('preview-delivery')).toContainText('15:30');
    await expect(page.getByTestId('preview-delivery')).not.toContainText('suggested');
    await page.screenshot({ path: path.join(SHOTS, 'booking-review.png'), fullPage: true });
  });

  test('shipment page shows it apart from the reported arrival, and the edit drawer changes it', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { expectedDeliveryAt: `${plus(tomorrow(), 3)}T18:00` });
    await loginUi(page, USERS.shipperHead, `/shipments/${trip.id}`);
    await expect(page.getByTestId('expected-delivery')).toContainText('18:00');
    await expect(page.getByTestId('reported-arrival')).toHaveCount(0);
    await page.getByRole('button', { name: /^Edit/ }).first().click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByLabel(/^Expected delivery/)).toHaveValue(`${plus(tomorrow(), 3)}T18:00`);
    await expect(drawer.getByText('The carrier is told when you change it.')).toBeVisible();
    await drawer.getByLabel(/^Expected delivery/).fill(`${plus(tomorrow(), 5)}T12:00`);
    await page.screenshot({ path: path.join(SHOTS, 'edit-drawer.png') });
    await drawer.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByTestId('expected-delivery')).toContainText('12:00');
    await page.screenshot({ path: path.join(SHOTS, 'shipment.png'), fullPage: true });
  });

  test('chat card: still five questions; the line is edited in the card and then stays when the pickup changes', async ({ page }) => {
    await loginUi(page, USERS.shipperHead);
    await page.getByTestId('assistant-open').click();
    const reply = () => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
    await reply().getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ }).click();
    const tap = async (question: string, value: string) => {
      await expect(reply()).toContainText(question);
      await expect(reply().getByTestId('assistant-chip').first()).toBeVisible();
      const direct = reply().locator(`[data-testid="assistant-chip"][data-value="${value}"]`);
      if (await direct.count()) return direct.click();
      await reply().getByTestId('assistant-more').click();
      await reply().locator(`[data-testid="assistant-list-option"][data-value="${value}"]`).click();
    };
    const type = async (question: string, text: string) => {
      await expect(reply()).toContainText(question);
      await page.getByTestId('assistant-input').fill(text);
      await page.getByTestId('assistant-input').press('Enter');
    };
    await tap('Pickup from?', 'Ambattur DC, Chennai');
    await tap('Drop to?', 'Hosur Plant, Bengaluru');
    await type('Material?', 'Steel coils');
    await type('Weight?', '9 tonnes');
    await expect(reply()).toContainText('Pickup time?');
    await reply().getByTestId('assistant-picker-ok').click();

    const card = page.getByTestId('assistant-action-card').last();
    const line = card.locator('[data-testid="assistant-action-line"][data-label="Expected delivery"]');
    await expect(line).toContainText('(suggested)');
    const edit = async (key: string, value: string) => {
      await card.locator(`[data-testid="summary-edit"][data-key="${key}"]`).click();
      const editor = card.getByTestId('summary-editor');
      await editor.locator('input').fill(value);
      await editor.getByTestId('summary-save').click();
      await expect(card.getByTestId('summary-editor')).toHaveCount(0, { timeout: 20_000 });
    };
    await edit('expectedDeliveryAt', `${plus(tomorrow(), 8)}T16:45`);
    await expect(line).toContainText('4:45 pm');
    await expect(line).not.toContainText('suggested');
    await edit('pickupDate', `${plus(tomorrow(), 1)}T09:00`);
    await expect(line).toContainText('4:45 pm');
    await page.getByTestId('assistant-panel').screenshot({ path: path.join(SHOTS, 'chat-card.png') });
    await card.getByTestId('assistant-action-confirm').click();
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    const number = /SH-\d+/.exec((await card.getByTestId('assistant-action-result').textContent()) ?? '')![0];
    const anita = await asUser(page.request, USERS.shipperHead);
    const list = (await (await anita.get(`/trips?q=${number}`)).json()) as { trips: { number: string; expectedDeliveryAt: string }[] };
    expect(list.trips.find((t) => t.number === number)!.expectedDeliveryAt).toBe(new Date(`${plus(tomorrow(), 8)}T16:45:00+05:30`).toISOString());
  });
});
