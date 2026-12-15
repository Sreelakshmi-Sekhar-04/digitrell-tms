import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';

/**
 * Book a shipment: the name across the app, the chat's grouped booking (a few grouped cards instead of one
 * Next per field) and the booking page's titled groups with one-tap days and times. Bookings are checked in the API.
 */
const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const form = (page: Page) => lastReply(page).getByTestId('assistant-form');
const step = (page: Page) => form(page).getByTestId('assistant-form-step');
const field = (page: Page, key: string) => form(page).locator(`[data-field="${key}"]`);
const tap = (page: Page, key: string, name: string) =>
  field(page, key).getByTestId('assistant-form-option').filter({ hasText: name }).first().click();
/** A booking page field by its label (which may end in " *" or " (optional)"). */
const pageField = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

async function openBooking(page: Page) {
  await loginUi(page, USERS.demoHead);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await page.getByTestId('assistant-starter').filter({ hasText: 'Book a shipment' }).click();
  await expect(form(page)).toBeVisible();
}

/** Route, schedule and cargo for Chennai → Hyderabad, 32ft SXL; stops on the carrier step. */
async function fillToCarrierStep(page: Page) {
  await expect(step(page)).toHaveAttribute('data-step', 'route');
  await tap(page, 'pickup', 'Sriperumbudur Plant, Chennai');
  await tap(page, 'drop', 'Kompally DC, Hyderabad');
  // A group of one-tap answers moves on by itself.
  await expect(step(page)).toHaveAttribute('data-step', 'schedule');
  await tap(page, 'pickupDate', 'Tomorrow');
  await tap(page, 'reportingAt', '09:00');
  await expect(step(page)).toHaveAttribute('data-step', 'cargo');
  // A long list is one dropdown: no search box and no wall of chips.
  await expect(field(page, 'truckType').getByTestId('assistant-form-option')).toHaveCount(0);
  await expect(field(page, 'truckType').getByRole('searchbox')).toHaveCount(0);
  await field(page, 'truckType').getByRole('combobox').selectOption('32ft SXL');
  await tap(page, 'material', 'Wheat atta');
  await field(page, 'packageQty').getByRole('spinbutton').fill('200');
  await field(page, 'packageUnit').getByRole('combobox').selectOption('Bags');
  await field(page, 'weight').getByRole('spinbutton').fill('14');
  await shot(page, '19-chat-booking-cargo');
  // Tonnes is preselected, as on the booking page.
  await expect(field(page, 'weightUnit').getByRole('button', { name: 'tonnes' })).toHaveAttribute('aria-pressed', 'true');
  await form(page).getByTestId('assistant-form-next').click();
  await expect(step(page)).toHaveAttribute('data-step', 'carrier');
}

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
    await expect(page.getByTestId('assistant-starter').filter({ hasText: 'Book a shipment' })).toBeVisible();
    await expect(page.getByTestId('assistant-panel')).not.toContainText(/book a truck/i);
    await page.getByTestId('assistant-starter').filter({ hasText: 'Other' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(page.getByTestId('assistant-panel')).not.toContainText(/book a truck/i);
  });
});

test.describe('Book a shipment in the assistant', () => {
  test('grouped questions, few steps, summary, confirm, and the booking is saved', async ({ page, request }) => {
    await openBooking(page);
    // Related details together: the route card asks pickup and drop at once.
    await expect(field(page, 'pickup')).toBeVisible();
    await expect(field(page, 'drop')).toBeVisible();
    await expect(form(page).getByTestId('assistant-form-next')).toBeDisabled(); // required fields first
    await shot(page, '11-chat-booking-route');
    await fillToCarrierStep(page);
    await shot(page, '12-chat-booking-carrier');

    await tap(page, 'sourcingMode', 'Broadcast');
    await expect(step(page)).toHaveAttribute('data-step', 'review');
    // Optional details are offered, never required.
    await form(page).getByTestId('assistant-form-optional').locator('summary').click();
    await field(page, 'reference').getByRole('textbox').fill('PO-GUIDED-1');
    await expect(form(page).getByTestId('assistant-form-answer')).toHaveCount(11); // 10 answers given and the reference; the weight unit is a default (tonnes), not listed as chosen
    await shot(page, '13-chat-booking-review');
    await form(page).getByTestId('assistant-form-submit').click();

    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    await expect(card).toContainText('Sriperumbudur Plant, Chennai');
    await expect(card).toContainText('Kompally DC, Hyderabad');
    await expect(card).toContainText('Wheat atta (200 Bags)');
    await expect(card).toContainText('14 t');
    await expect(card).toContainText('PO-GUIDED-1');
    await expect(card).toContainText('Broadcast');
    await expect(lastReply(page)).toContainText('nothing is booked until you do');
    await shot(page, '14-chat-booking-summary');

    // Nothing was created before Confirm.
    const api = await asUser(request, USERS.demoHead);
    const before = (await (await api.get('/trips?days=0&q=PO-GUIDED-1')).json()) as { total: number };
    expect(before.total).toBe(0);

    await card.getByRole('button', { name: 'Confirm booking' }).click();
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    const result = card.getByTestId('assistant-action-result');
    await expect(result).toContainText(/Booked SH-\d+/);
    await shot(page, '15-chat-booking-confirmed');
    const number = ((await result.textContent()) ?? '').match(/SH-\d+/)![0];
    const after = (await (await api.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string; number: string; reference?: string }[] };
    expect(after.trips).toHaveLength(1);
    const { trip } = (await (await api.get(`/trips/${after.trips[0].id}`)).json()) as {
      trip: { number: string; reference: string; truckType: string; weightTonnes: number; sourcingMode: string; pickup: { name: string }; drop: { name: string } };
    };
    expect(trip).toMatchObject({ reference: 'PO-GUIDED-1', truckType: '32ft SXL', weightTonnes: 14, sourcingMode: 'BROADCAST' });
    expect(trip.pickup.name).toBe('Sriperumbudur Plant');
    expect(trip.drop.name).toBe('Kompally DC');

    // The card opens the new shipment's own page.
    await card.getByTestId('assistant-action-result-link').click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${after.trips[0].id}$`));
    await expect(page.getByText(number).first()).toBeVisible();
  });

  test('an earlier answer can be changed from the review; Contract asks only for the carriers', async ({ page }) => {
    await openBooking(page);
    await fillToCarrierStep(page);
    await tap(page, 'sourcingMode', 'Contract');
    await expect(step(page)).toHaveAttribute('data-step', 'review');
    // Change the drop: tapping the answer opens its group with the other values kept.
    await form(page).getByTestId('assistant-form-answer').filter({ hasText: 'Drop' }).click();
    await expect(step(page)).toHaveAttribute('data-step', 'route');
    await expect(field(page, 'pickup').getByRole('button', { name: 'Sriperumbudur Plant, Chennai' })).toHaveAttribute('aria-pressed', 'true');
    await tap(page, 'drop', 'Kompally DC, Hyderabad');
    await expect(step(page)).toHaveAttribute('data-step', 'review');
    await form(page).getByTestId('assistant-form-submit').click();

    // The lane has several contract carriers: the next card asks only which ones (everything else is kept).
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(form(page)).toBeVisible();
    await expect(step(page)).toHaveAttribute('data-step', 'details');
    await expect(form(page).getByTestId('assistant-form-field')).toHaveCount(1);
    await expect(field(page, 'carriers')).toBeVisible();
    await shot(page, '16-chat-booking-choose-carriers');
    await tap(page, 'carriers', 'All carriers');
    await form(page).getByTestId('assistant-form-next').click();
    await form(page).getByTestId('assistant-form-submit').click();
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText('Contract');
    // Change details reopens the form with every answer kept; Cancel leaves nothing booked.
    await card.getByRole('button', { name: /Cancel/ }).click();
    await expect(card).toHaveAttribute('data-status', 'CANCELLED');
  });

  test('Repeat a recent shipment fills route, truck and material in one tap', async ({ page }) => {
    await openBooking(page);
    const repeat = lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: /^Repeat:/ }).first();
    await expect(repeat).toBeVisible();
    await repeat.click();
    await expect(lastReply(page)).toContainText('I filled in the route, truck and material');
    // Route is known, so the first card is the schedule.
    await expect(step(page)).toHaveAttribute('data-step', 'schedule');
    await expect(form(page).getByTestId('assistant-form-answer').filter({ hasText: 'Pickup' })).toBeVisible();
  });
});

test.describe('Book a shipment page', () => {
  test('titled groups, one-tap day and time, same rules, and the booking is saved', async ({ page, request }) => {
    await loginUi(page, USERS.demoHead, '/shipments/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['Route and timing', 'Truck and cargo', 'Find a carrier']);
    // Required fields are still checked by the same rules.
    await page.getByRole('button', { name: 'Clear' }).click();
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByText('Choose how to find a carrier.')).toBeVisible();

    await pageField(page, 'Pickup').selectOption({ label: 'Sriperumbudur Plant, Chennai' });
    await pageField(page, 'Drop').selectOption({ label: 'Kompally DC, Hyderabad' });
    await page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' }).click();
    await expect(page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('booking-time-pick').filter({ hasText: '09:00' }).click();
    const reporting = await pageField(page, 'Reporting time').inputValue();
    expect(reporting).toMatch(/T09:00$/);
    expect(reporting.slice(0, 10)).toBe(await pageField(page, 'Pickup date').inputValue());
    await page.getByText(/^32 ?ft SXL$/).click();
    await pageField(page, 'Weight').fill('12');
    await pageField(page, 'Material name').fill('Wheat atta');
    await pageField(page, 'Qty').fill('150');
    await page.getByLabel(/^Unit/).first().selectOption('Bags');
    await shot(page, '17-booking-page-groups');
    await page.getByText('Broadcast', { exact: true }).click();
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByText('Check the details. Nothing is sent until you confirm.')).toBeVisible();
    await shot(page, '18-booking-page-review');
    await page.getByRole('button', { name: /^Confirm/ }).first().click();
    await expect(page).toHaveURL(/\/shipments\/(?!new$)[a-z0-9]+$/);
    const id = page.url().split('/').pop()!;
    const api = await asUser(request, USERS.demoHead);
    const { trip } = (await (await api.get(`/trips/${id}`)).json()) as { trip: { truckType: string; weightTonnes: number; reportingAt: string } };
    expect(trip.truckType).toBe('32ft SXL');
    expect(trip.weightTonnes).toBe(12);
  });
});
