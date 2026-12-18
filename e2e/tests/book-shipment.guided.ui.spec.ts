import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { book, carrierAccepts, refs } from './trips.helpers';
import { LANE_A, bookToCard, card, cardLine, chooseMode, lastReply, openBooking } from './assistant.booking-steps.helpers';
import { clickBook, openChat, panel } from './assistant.simple.helpers';

/**
 * Book a shipment: the name across the app, the chat's booking (mode choice, route, date and slots, shipment details, review;
 * the rules behind it are in assistant.booking-steps.ui.spec.ts and the flow in assistant.simple-booking.ui.spec.ts) and the
 * booking page's titled groups with one-tap days and times. Bookings are checked in the API. The chat books in the seed
 * company (Anita), so the demo company keeps its fixed shipments.
 */
/** A booking page field by its label (which may end in " *" or " (optional)"). */
const pageField = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.describe('Book a shipment: naming', () => {
  test('the app says "Book a shipment" in the shortcuts, page, assistant and its first reply', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.goto('/shipments');
    await expect(page.getByRole('link', { name: '+ Book a shipment' })).toBeVisible();
    await page.getByRole('link', { name: '+ Book a shipment' }).click();
    await expect(page).toHaveURL(/\/shipments\/new$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    // The Shipments menu item stays highlighted on its page.
    await expect(page.getByRole('link', { name: 'Shipments', exact: true }).first()).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('assistant-open').click();
    await expect(page.getByTestId('assistant-chip').filter({ hasText: /^Book a shipment$/ })).toBeVisible();
    await expect(panel(page)).not.toContainText(/book a truck/i);
    await page.getByTestId('assistant-more').first().click();
    await expect(page.getByTestId('assistant-list')).toBeVisible();
    await expect(panel(page)).not.toContainText(/book a truck/i);
  });
});

test.describe('Book a shipment in the assistant', () => {
  test('mode, route, schedule, shipment, review, confirm, and the booking is saved', async ({ page, request }) => {
    const ref = `PO-GUIDED-${uniq()}`;
    await openBooking(page);
    // The mode is asked first; no place, date or truck is asked before it.
    await expect(lastReply(page)).toContainText('How would you like to book your shipment?');
    await expect(page.getByTestId('assistant-route-pickup')).toHaveCount(0);
    await bookToCard(page, { lane: LANE_A, mode: 'Broadcast', cargo: { material: 'Wheat atta', qty: '200', unit: 'Bags', weight: '14' } });
    await card(page).getByTestId('summary-add').selectOption('reference');
    await card(page).getByTestId('summary-editor').getByRole('textbox').fill(ref);
    await card(page).getByTestId('summary-save').click();
    await expect(card(page)).toContainText(ref);
    await expect(card(page)).toHaveAttribute('data-status', 'PENDING');
    await expect(card(page)).toContainText('Ambattur DC, Chennai');
    await expect(card(page)).toContainText('Hosur Plant, Bengaluru');
    await expect(card(page)).toContainText('Wheat atta (200 Bags)');
    await expect(card(page)).toContainText('14 t');
    await expect(card(page)).toContainText('Broadcast');
    await expect(lastReply(page)).toContainText('Nothing is booked until then');
    await shot(page, '14-chat-booking-summary');

    // Nothing was created before Confirm.
    const api = await asUser(request, USERS.shipperHead);
    const before = (await (await api.get(`/trips?days=0&q=${ref}`)).json()) as { total: number };
    expect(before.total).toBe(0);

    await card(page).getByRole('button', { name: 'Confirm booking' }).click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    const result = card(page).getByTestId('assistant-action-result');
    await expect(result).toContainText(/Booked SH-\d+/);
    await shot(page, '15-chat-booking-confirmed');
    const number = ((await result.textContent()) ?? '').match(/SH-\d+/)![0];
    const after = (await (await api.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string; number: string; reference?: string }[] };
    expect(after.trips).toHaveLength(1);
    const { trip } = (await (await api.get(`/trips/${after.trips[0].id}`)).json()) as {
      trip: { number: string; reference: string; truckType: string; weightTonnes: number; sourcingMode: string; pickup: { name: string }; drop: { name: string } };
    };
    expect(trip).toMatchObject({ reference: ref, truckType: '32ft MXL', weightTonnes: 14, sourcingMode: 'BROADCAST' });
    expect(trip.pickup.name).toBe('Ambattur DC');
    expect(trip.drop.name).toBe('Hosur Plant');

    // The card opens the new shipment's own page.
    await card(page).getByTestId('assistant-action-result-link').first().click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${after.trips[0].id}$`));
    await expect(page.getByText(number).first()).toBeVisible();
  });

  test('an answer can be changed on the review card; Contract names its carrier there', async ({ page }) => {
    await openBooking(page);
    await bookToCard(page, { lane: LANE_A, mode: 'Contract', cargo: { weight: '14' } });
    const first = card(page);
    await expect(first).toContainText('Contract');
    await expect(first.locator('[data-testid="assistant-action-line"]').filter({ hasText: 'Carrier search' })).toContainText('Kaveri Roadlines');
    await expect(cardLine(page, 'Weight')).toContainText('14 t');
    // Change the weight from its line; the card keeps everything else.
    await first.locator('[data-testid="summary-edit"][data-key="weight"]').click();
    await first.getByTestId('summary-editor').getByRole('spinbutton', { name: 'Weight' }).fill('15');
    await first.getByTestId('summary-save').click();
    await expect(cardLine(page, 'Weight')).toContainText('15 t');
    await expect(first).toContainText('Contract');
    await expect(first).toContainText(LANE_A.pickup);
    // Cancel leaves nothing booked.
    await first.getByRole('button', { name: /Cancel/ }).click();
    await expect(first).toHaveAttribute('data-status', 'CANCELLED');
  });

  test('Repeat a recent shipment: its card is the first choice, and one tap brings its route, truck and goods', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const material = `Zq bran oil ${uniq()}`;
    const past = await book(anita, r, { sourcingMode: 'CONTRACT', carrierIds: [r.kaveri], materials: [{ name: material, packageQty: 20, packageUnit: 'Drums' }], weightTonnes: 16 });
    expect((await carrierAccepts(request, past.number, r.kaveri)).status()).toBe(200);
    await openChat(page);
    await clickBook(page);
    const repeat = lastReply(page).getByTestId('assistant-chip').filter({ hasText: material }).first();
    await expect(repeat).toBeVisible();
    await expect(repeat).toContainText(past.number);
    await repeat.click();
    // A repeat never picks the mode: it is asked next, with the route, truck and goods already copied.
    await expect(lastReply(page)).toContainText(`a new booking like ${past.number}`);
    await chooseMode(page, 'Contract');
    await page.locator('[data-testid="assistant-group"][data-group="trip"]:not([aria-disabled="true"])').getByTestId('assistant-group-ok').click();
    await expect(card(page)).toBeVisible();
    await expect(cardLine(page, 'Pickup')).toContainText('Ambattur DC');
    await expect(cardLine(page, 'Truck')).toContainText('32ft MXL');
    await expect(cardLine(page, 'Material')).toContainText(`${material} (20 Drums)`);
  });
});

test.describe('Book a shipment page', () => {
  test('titled groups, one-tap day and time, same rules, and the booking is saved', async ({ page, request }) => {
    await loginUi(page, USERS.demoHead, '/shipments/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    await page.getByRole('button', { name: 'Clear' }).click();
    // The method is asked first; the other groups follow it.
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['How would you like to book your shipment?']);
    await expect(page.getByRole('button', { name: 'Review and confirm' })).toHaveCount(0);
    await page.getByRole('radio', { name: /^Broadcast/ }).check();
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['How would you like to book your shipment?', 'Route']);

    await pageField(page, 'Pickup').selectOption({ label: 'Sriperumbudur Plant, Chennai' });
    await pageField(page, 'Drop').selectOption({ label: 'Kompally DC, Hyderabad' });
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['How would you like to book your shipment?', 'Route', 'Truck type']);
    await page.locator('[data-testid="truck-suggestion"][data-truck="32ft SXL"]').click();
    await page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' }).click();
    await expect(page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('booking-time-pick').filter({ hasText: '09:00' }).click();
    const reporting = await pageField(page, 'Reporting time').inputValue();
    expect(reporting).toMatch(/T09:00$/);
    expect(reporting.slice(0, 10)).toBe(await pageField(page, 'Pickup date').inputValue());
    await pageField(page, 'Weight').fill('12');
    await pageField(page, 'Material name').fill('Wheat atta');
    await pageField(page, 'Qty').fill('150');
    await page.getByLabel(/^Unit/).first().selectOption('Bags');
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['How would you like to book your shipment?', 'Route', 'Truck type', 'Shipment details and carriers']);
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByText('Check the details. Nothing is sent until you confirm.')).toBeVisible();
    await page.getByRole('button', { name: /^Confirm/ }).first().click();
    await expect(page).toHaveURL(/\/shipments\/(?!new$)[a-z0-9]+$/);
    const id = page.url().split('/').pop()!;
    const api = await asUser(request, USERS.demoHead);
    const { trip } = (await (await api.get(`/trips/${id}`)).json()) as { trip: { truckType: string; weightTonnes: number; reportingAt: string } };
    expect(trip.truckType).toBe('32ft SXL');
    expect(trip.weightTonnes).toBe(12);
  });
});
