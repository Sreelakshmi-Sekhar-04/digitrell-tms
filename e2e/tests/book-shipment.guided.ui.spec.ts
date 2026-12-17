import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { book, refs } from './trips.helpers';
import {
  LANE_A,
  actionCard,
  chooseMethod,
  field,
  carrierRows,
  chooseTruck,
  fillDetails,
  fillRoute,
  form,
  lastReply,
  openBooking,
  review,
  stepEl,
  tickCarrier,
} from './assistant.booking-steps.helpers';

/**
 * Book a shipment: the name across the app, the chat's five-step booking (method, route, suggested trucks, details, review;
 * the five steps themselves are covered in assistant.booking-steps.ui.spec.ts) and the booking page's titled groups
 * with one-tap days and times. Bookings are checked in the API. The chat books in the seed company (Anita), so the
 * demo company keeps its fixed shipments.
 */
const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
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
    await expect(page.getByTestId('assistant-starter').filter({ hasText: 'Book a shipment' })).toBeVisible();
    await expect(page.getByTestId('assistant-panel')).not.toContainText(/book a truck/i);
    await page.getByTestId('assistant-starter').filter({ hasText: 'Other' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(page.getByTestId('assistant-panel')).not.toContainText(/book a truck/i);
  });
});

test.describe('Book a shipment in the assistant', () => {
  test('five steps, review, confirm, and the booking is saved', async ({ page, request }) => {
    const ref = `PO-GUIDED-${uniq()}`;
    await openBooking(page);
    // The method is asked first; Continue is always pressable and says what is missing.
    await expect(form(page).getByTestId('assistant-form-heading')).toHaveText('How would you like to book your shipment?');
    await expect(field(page, 'pickup')).toHaveCount(0);
    await expect(form(page).getByTestId('assistant-form-next')).toBeEnabled();
    await chooseMethod(page, 'Broadcast');
    // Related details together: the route card asks pickup and drop at once.
    await expect(field(page, 'pickup')).toBeVisible();
    await expect(field(page, 'drop')).toBeVisible();
    await shot(page, '11-chat-booking-route');
    await fillRoute(page, LANE_A.pickup, LANE_A.drop);
    // The trucks that can be booked on this route come next, before any detail.
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await chooseTruck(page, LANE_A.truck);
    // Tonnes is preselected, as on the booking page.
    await expect(field(page, 'weightUnit').getByRole('combobox')).toHaveValue('tonnes');
    await fillDetails(page, { material: 'Wheat atta', qty: '200', unit: 'Bags', weight: '14' });
    // Optional details are offered, never required.
    await form(page).getByTestId('assistant-form-optional').locator('summary').click();
    await field(page, 'reference').getByRole('textbox').fill(ref);
    await shot(page, '19-chat-booking-cargo');
    await expect(form(page).getByTestId('assistant-form-broadcast-count')).toBeVisible();
    await shot(page, '12-chat-booking-carrier');
    await review(page);

    const card = actionCard(page);
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    await expect(card).toContainText('Ambattur DC, Chennai');
    await expect(card).toContainText('Hosur Plant, Bengaluru');
    await expect(card).toContainText('Wheat atta (200 Bags)');
    await expect(card).toContainText('14 t');
    await expect(card).toContainText(ref);
    await expect(card).toContainText('Broadcast');
    await expect(lastReply(page)).toContainText('Nothing is booked until then');
    await shot(page, '14-chat-booking-summary');

    // Nothing was created before Confirm.
    const api = await asUser(request, USERS.shipperHead);
    const before = (await (await api.get(`/trips?days=0&q=${ref}`)).json()) as { total: number };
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
    expect(trip).toMatchObject({ reference: ref, truckType: '32ft MXL', weightTonnes: 14, sourcingMode: 'BROADCAST' });
    expect(trip.pickup.name).toBe('Ambattur DC');
    expect(trip.drop.name).toBe('Hosur Plant');

    // The card opens the new shipment's own page.
    await card.getByTestId('assistant-action-result-link').first().click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${after.trips[0].id}$`));
    await expect(page.getByText(number).first()).toBeVisible();
  });

  test('an earlier answer can be changed from the review; Contract asks only for the carriers', async ({ page }) => {
    await openBooking(page);
    // Contract: the method shows no carrier; the carriers with a rate for the route, truck and date are ticked on the details card.
    await chooseMethod(page, 'Contract');
    await fillRoute(page, LANE_A.pickup, LANE_A.drop);
    await chooseTruck(page, LANE_A.truck);
    await fillDetails(page, { weight: '14' });
    const rows = carrierRows(page);
    await expect(rows).toHaveCount(LANE_A.carriers);
    await expect(field(page, 'carriers').getByRole('checkbox', { checked: true })).toHaveCount(0); // none ticked for the person
    for (const n of ['Deccan Freight Carriers', 'Kaveri Roadlines', 'NorthStar Logistics']) await tickCarrier(page, n);
    for (let i = 0; i < LANE_A.carriers; i++) await expect(rows.nth(i).getByRole('checkbox')).toBeChecked();
    await shot(page, '16-chat-booking-choose-carriers');
    await review(page);
    const first = actionCard(page);
    await expect(first).toContainText('Contract');
    for (const n of ['Deccan Freight Carriers', 'Kaveri Roadlines', 'NorthStar Logistics'])
      await expect(first.locator('[data-testid="assistant-action-line"]').filter({ hasText: 'Carrier search' })).toContainText(n);

    // Edit details reopens the form with every answer kept; change the weight from its answer row.
    await first.getByTestId('assistant-action-edit').click();
    await expect(form(page).getByTestId('assistant-form-heading')).toHaveText('What would you like to change?');
    await form(page).getByTestId('assistant-form-answer').filter({ hasText: 'Details' }).click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
    await expect(field(page, 'weight').getByRole('spinbutton')).toHaveValue('14');
    await field(page, 'weight').getByRole('spinbutton').fill('15');
    await review(page);
    const second = actionCard(page);
    await expect(second).toContainText('15 t');
    await expect(second).toContainText('Contract');
    // The older card no longer offers Confirm; Cancel leaves nothing booked.
    await expect(replies(page).nth(1).getByTestId('assistant-action-card')).toHaveAttribute('data-status', 'CANCELLED');
    await second.getByRole('button', { name: /Cancel/ }).click();
    await expect(second).toHaveAttribute('data-status', 'CANCELLED');
  });

  test('Repeat a recent shipment fills route, truck and material in one tap', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const material = `Rice bran oil ${uniq()}`;
    await book(anita, await refs(anita), { materials: [{ name: material, packageQty: 20, packageUnit: 'Drums' }], weightTonnes: 16 });
    await openBooking(page);
    const repeat = lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: material }).first();
    await expect(repeat).toBeVisible();
    await repeat.click();
    await expect(lastReply(page)).toContainText('I filled in the route, vehicle, body type, material, package unit and weight');
    // A repeat never picks the method: the first card is the method; the copied route is already answered.
    await expect(stepEl(page)).toHaveAttribute('data-step', 'method');
    await expect(form(page).getByTestId('assistant-form-answer').filter({ hasText: 'Route' })).toContainText('Ambattur DC, Chennai');
    await field(page, 'sourcingMode').getByRole('button', { name: /^Broadcast/ }).click();
    // The truck is kept only if suggested for the method and route: it is, and still needs the person's confirmation.
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(field(page, 'truckType').locator('[data-testid="assistant-form-option"][data-truck="32ft MXL"]')).toHaveAttribute('aria-pressed', 'true');
    await form(page).getByTestId('assistant-form-next').click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
    // Date, time and quantity are asked; the copied material, unit and weight stay.
    await fillDetails(page, { material: '', unit: '', weight: '' });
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
    // The free slots at the pickup on that day (its working hours), not fixed times.
    await page.getByTestId('booking-slots').locator('[data-testid="slot"][data-time="09:00"]').click();
    const reporting = await pageField(page, 'Reporting time').inputValue();
    expect(reporting).toMatch(/T09:00$/);
    expect(reporting.slice(0, 10)).toBe(await pageField(page, 'Pickup date').inputValue());
    await pageField(page, 'Total shipment weight').fill('12');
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
