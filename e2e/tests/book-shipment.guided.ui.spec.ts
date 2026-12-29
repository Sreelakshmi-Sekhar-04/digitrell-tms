import { pickPlace } from './booking.form.helpers';
import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { book, refs } from './trips.helpers';
import { LANE_A } from './assistant.booking-steps.helpers';
import * as chat from './chat.helpers';
import { choose } from './chat.helpers';

/**
 * Book a shipment: the name across the app, the chat's five-step booking (method, route, suggested trucks, details, review;
 * the five steps themselves are covered in assistant.booking-steps.ui.spec.ts) and the booking page's titled groups
 * with one-tap days and times. Bookings are checked in the API. The chat books in the seed company (Anita), so the
 * demo company keeps its fixed shipments.
 */
/** A booking page field by its label (which may end in " *" or " (optional)"). */
const pageField = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.describe('Book a shipment: naming', () => {
  test('the app says "Book a shipment" in the shortcuts, page, assistant and its first reply', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).not.toHaveURL(/\/login/); // signed in before going on
    await page.goto('/shipments');
    await expect(page.getByRole('link', { name: '+ Book a shipment' })).toBeVisible();
    await page.getByRole('link', { name: '+ Book a shipment' }).click();
    await expect(page).toHaveURL(/\/shipments\/new$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    // The Shipments menu item stays highlighted on its page.
    await expect(page.getByRole('link', { name: 'Shipments', exact: true }).first()).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('assistant-open').click();
    await expect(page.getByTestId('assistant-chip').filter({ hasText: 'Book a shipment' })).toBeVisible();
    await expect(page.getByTestId('assistant-panel')).not.toContainText(/book a truck/i);
    await choose(page, 'Ask something else');
    await expect(page.getByTestId('assistant-panel')).not.toContainText(/book a truck/i);
  });
});

test.describe('Book a shipment in the assistant', () => {
  const toCard = async (page: Page) => {
    await chat.startBooking(page, USERS.shipperHead);
    await chat.bookToCard(page, { pickup: LANE_A.pickup, drop: LANE_A.drop, material: 'Wheat atta', weight: '14 tonnes' });
  };

  test('five questions, the card, confirm, and the booking is saved', async ({ page, request }) => {
    const ref = `PO-GUIDED-${uniq()}`;
    await toCard(page);
    await shot(page, '12-chat-booking-carrier');
    await chat.useMode(page, 'Broadcast');
    await chat.changeLine(page, 'material', async (e) => {
      await e.getByLabel('Packages', { exact: true }).fill('200');
      await e.getByLabel('Package unit').selectOption('Bags');
    });
    await (await chat.addDetail(page, 'reference')).getByRole('textbox').fill(ref);
    await chat.saveDetail(page);
    const card = chat.summary(page);
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    for (const text of [LANE_A.pickup, LANE_A.drop, 'Wheat atta', '200 Bags', '14 t', ref, 'Broadcast']) await expect(card).toContainText(text);
    await expect(chat.lastReply(page)).toContainText('Tap Confirm booking when ready.'); // nothing is booked until then
    await shot(page, '14-chat-booking-summary');

    const api = await asUser(request, USERS.shipperHead);
    const before = (await (await api.get(`/trips?days=0&q=${ref}`)).json()) as { total: number };
    expect(before.total).toBe(0); // nothing created before Confirm

    const number = await chat.confirmBooking(page);
    await shot(page, '15-chat-booking-confirmed');
    const after = (await (await api.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string }[] };
    expect(after.trips).toHaveLength(1);
    const { trip } = (await (await api.get(`/trips/${after.trips[0].id}`)).json()) as {
      trip: { reference: string; truckType: string; weightTonnes: number; sourcingMode: string; pickup: { name: string }; drop: { name: string } };
    };
    expect(trip).toMatchObject({ reference: ref, truckType: '32ft MXL', weightTonnes: 14, sourcingMode: 'BROADCAST' });
    expect(trip.pickup.name).toBe('Ambattur DC');
    expect(trip.drop.name).toBe('Hosur Plant');
    await card.getByTestId('assistant-action-result-link').first().click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${after.trips[0].id}$`));
    await expect(page.getByText(number).first()).toBeVisible();
  });

  test('an earlier answer can be changed from the card; Cancel leaves nothing booked', async ({ page, request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const total = async () => ((await (await api.get('/trips?days=0')).json()) as { total: number }).total;
    await toCard(page);
    await chat.useMode(page, 'Contract');
    const boxes = chat.askedCarriers(page).getByTestId('assistant-carrier-option');
    await expect(boxes).toHaveCount(LANE_A.carriers);
    for (const n of ['Deccan Freight Carriers', 'Kaveri Roadlines', 'NorthStar Logistics']) await expect(boxes.filter({ hasText: n }).getByRole('checkbox')).toBeChecked();
    const before = await total();
    await chat.changeLine(page, 'weight', (e) => e.getByLabel('Weight', { exact: true }).fill('15'));
    await expect(chat.line(page, 'Weight')).toContainText('15 t');
    await expect(chat.line(page, 'Carrier search')).toContainText('Contract:');
    await expect(page.getByTestId('assistant-action-confirm')).toHaveCount(1); // only one summary can be confirmed
    await chat.summary(page).getByTestId('assistant-action-cancel').click();
    await expect(chat.summary(page)).toHaveAttribute('data-status', 'CANCELLED');
    await expect(page.getByTestId('assistant-chip').filter({ hasText: 'Edit details' }).last()).toBeVisible(); // not a dead end
    expect(await total()).toBe(before);
  });

  test('a past shipment of the route is one tap: route, truck and goods are filled', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const material = `Rice bran oil ${uniq()}`;
    await book(anita, await refs(anita), { materials: [{ name: material, packageQty: 20, packageUnit: 'Drums' }], weightTonnes: 16 });
    await chat.startBooking(page, USERS.shipperHead);
    await chat.choose(page, LANE_A.pickup);
    await chat.choose(page, LANE_A.drop);
    await chat.choose(page, new RegExp(material));
    const card = chat.summary(page);
    await expect(card).toHaveAttribute('data-status', 'PENDING'); // never booked by the tap itself
    for (const text of [LANE_A.pickup, LANE_A.drop, material, '16 t']) await expect(card).toContainText(text);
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

    await pickPlace(page, 'Pickup', 'Sriperumbudur Plant, Chennai');
    await pickPlace(page, 'Delivery', 'Kompally DC, Hyderabad');
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['How would you like to book your shipment?', 'Route', 'Truck type']);
    await page.locator('[data-testid="truck-suggestion"][data-truck="32ft SXL"]').click();
    await page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' }).click();
    await expect(page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('booking-time-pick').filter({ hasText: '09:00' }).click();
    const reporting = await pageField(page, 'Reporting time').inputValue();
    expect(reporting).toMatch(/T09:00$/);
    expect(reporting.slice(0, 10)).toBe(await pageField(page, 'Pickup date').inputValue());
    await pageField(page, 'Total weight (declared)').fill('12');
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
