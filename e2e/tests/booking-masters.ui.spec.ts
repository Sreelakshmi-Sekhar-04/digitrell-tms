import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { reportAt } from './trips.helpers';

const field = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));

const BODY_TYPES = ['Open', 'Closed Body', 'Container', 'Box Body', 'Reefer', 'Flatbed', 'Platform', 'Trailer', 'Tipper', 'Tanker'];

/** Fills Chennai → Bengaluru (Ambattur DC → Hosur Plant) with the given truck type chip. */
async function fillBooking(page: Page, truckChip: string) {
  await loginUi(page, USERS.shipperHead, '/shipments/new');
  await page.getByRole('button', { name: 'Clear' }).click();
  await field(page, 'Pickup').selectOption({ label: 'Ambattur DC, Chennai' });
  await field(page, 'Drop').selectOption({ label: 'Hosur Plant, Bengaluru' });
  await field(page, 'Weight').fill('14');
  await field(page, 'Reporting time').fill(reportAt());
  await page.getByText(truckChip, { exact: true }).click();
  await field(page, 'Material name').fill('Frozen peas');
  await field(page, 'Qty').fill('10');
  await page.getByLabel(/^Unit/).first().selectOption('Cartons');
}

const contract = (page: Page) => page.getByRole('radio', { name: /^Contract/ });
const broadcast = (page: Page) => page.getByRole('radio', { name: /^Broadcast/ });

test.describe('Booking buttons', () => {
  test('Home and the Shipments header say "Book a shipment"', async ({ page }) => {
    await loginUi(page, USERS.shipperHead);
    await expect(page.getByRole('link', { name: 'Book a shipment', exact: true })).toBeVisible(); // Home's action button
    await page.goto('/shipments');
    await expect(page.getByRole('link', { name: '+ Book a shipment' })).toHaveCount(1);
    await expect(page.getByText(/book your first truck|book now/i)).toHaveCount(0);
  });

  test('a shipper with no shipments: the setup step and the empty list use the same words', async ({ page }) => {
    await loginUi(page, USERS.otherShipper);
    await expect(page.getByText('Welcome to DigitRell. Finish setup, then book a shipment.')).toBeVisible();
    const setup = page.getByRole('heading', { name: 'Set up in five steps' }).locator('..');
    await expect(setup.getByRole('link', { name: 'Book a shipment' })).toBeVisible();
    await expect(page.getByText(/book your first truck|book now/i)).toHaveCount(0);
    await page.goto('/shipments');
    await expect(page.getByText('No shipments yet')).toBeVisible();
    const links = page.getByRole('link', { name: '+ Book a shipment' });
    await expect(links).toHaveCount(2); // header and empty state, same label
    await links.last().click();
    await expect(page.getByRole('heading', { name: 'Book a shipment', level: 1 })).toBeVisible();
  });
});

test.describe('Body type and truck types on the booking form', () => {
  test('body type is a separate dropdown with every master value; the choice is saved on the shipment', async ({ page, request }) => {
    await fillBooking(page, '32 ft MXL');
    const select = field(page, 'Body type');
    await expect(select).toBeVisible();
    await expect(select.locator('option')).toHaveText(['Any body type', ...BODY_TYPES]);
    await select.selectOption('Reefer');
    await broadcast(page).check();
    await expect(page.getByText(/This request will be sent to \d+ carriers?/)).toBeVisible();
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByText(/32 ft MXL · Reefer body/)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm and request quotes' }).click();
    await expect(page).toHaveURL(new RegExp('/shipments/(?!new)[a-z0-9]+$'), { timeout: 60_000 });
    await expect(page.getByText(/· 32 ft MXL · Reefer body ·/)).toBeVisible();

    const anita = await asUser(request, USERS.shipperHead);
    const { trip } = await (await anita.get(`/trips/${page.url().split('/').pop()}`)).json();
    expect(trip.bodyType).toBe('Reefer');
  });

  test('truck type chips come from the master data with friendly names and capacity', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/shipments/new');
    const group = page.getByRole('group', { name: /^Truck type/ });
    for (const [label, cap] of [
      ['19 ft (Eicher)', '7 T'],
      ['22 ft Container', '10 T'],
      ['32 ft SXL', '7–9 T'],
      ['32 ft MXL', '15–18 T'],
      ['12-Wheel Open', '25 T'],
      ['40 ft Trailer', '25–32 T'],
    ])
      // The name reads "32 ft MXL, 15–18 T" (the comma is for screen readers only).
      await expect(group.getByRole('radio', { name: new RegExp(`^${label.replace(/[()]/g, '\\$&')}\\s*, ${cap}$`) })).toHaveCount(1);
    // No fixed capacity: just the name, no capacity text.
    for (const name of ['20 ft ISO Container (EXIM)', '40 ft ISO Container (EXIM)'])
      await expect(group.getByRole('radio', { name, exact: true })).toHaveCount(1);
    // Older types (14 ft, 17 ft, 20 ft SXL, 22 ft, 24 ft) are not offered for a new booking.
    await expect(group.getByRole('radio', { name: /^(14|17|22|24) ft$|^20 ft SXL$/ })).toHaveCount(0);
    await expect(page.getByText('Based on configuration')).toHaveCount(0);
  });
});

test.describe('How to find a carrier', () => {
  test('shown before the route is complete, with both methods selectable', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/shipments/new');
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByRole('radiogroup', { name: /How to find a carrier/ }).or(page.getByRole('group', { name: /How to find a carrier/ })).first()).toBeVisible();
    await expect(contract(page)).toBeEnabled();
    await expect(broadcast(page)).toBeEnabled();
    await contract(page).check();
    await expect(page.getByText('Choose the pickup, drop, truck type and pickup date to see the carriers for this route.')).toBeVisible();
  });

  test('a route with trucks lists the carriers for both methods', async ({ page }) => {
    await fillBooking(page, '32 ft MXL');
    await contract(page).check();
    const group = page.getByRole('group', { name: 'Carriers on contract for this route' });
    await expect(group.getByRole('checkbox').first()).toBeVisible();
    await broadcast(page).check();
    await expect(page.getByText(/This request will be sent to \d+ carriers?/)).toBeVisible();
    await expect(page.getByText('No trucks available for this route yet.')).toHaveCount(0);
  });

  test('a route without trucks keeps both methods, shows the empty state and the next step', async ({ page }) => {
    await fillBooking(page, '40 ft Trailer');
    await expect(contract(page)).toBeEnabled();
    await expect(broadcast(page)).toBeEnabled();
    await broadcast(page).check();
    await expect(broadcast(page)).toBeChecked();
    await expect(page.getByText('No trucks available for this route yet.')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'No trucks available' })).toContainText('Change the pickup, drop or truck type.');
    await expect(page.getByRole('link', { name: 'Master data › Lanes' })).toBeVisible(); // the logistics head can approve carriers
    await contract(page).check();
    await expect(page.getByText('No contract carriers for this route yet.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Master data › Rate cards' })).toBeVisible();

    // It cannot be sent as is: the review says what to do instead of failing silently.
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByText('No contract carriers for this route yet. Use Broadcast or change the route.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toHaveCount(0);
  });

  test('changing the route after choosing a method refreshes the carriers and keeps the method', async ({ page }) => {
    await fillBooking(page, '40 ft Trailer');
    await broadcast(page).check();
    await expect(page.getByText('No trucks available for this route yet.')).toBeVisible();
    await page.getByText('32 ft MXL', { exact: true }).click();
    await expect(page.getByText(/This request will be sent to \d+ carriers?/)).toBeVisible();
    await expect(page.getByText('No trucks available for this route yet.')).toHaveCount(0);
    await expect(broadcast(page)).toBeChecked();
    await page.getByText('12-Wheel Open', { exact: true }).click();
    await expect(page.getByText('No trucks available for this route yet.')).toBeVisible();
    await expect(page.getByText(/This request will be sent to/)).toHaveCount(0);
  });
});
