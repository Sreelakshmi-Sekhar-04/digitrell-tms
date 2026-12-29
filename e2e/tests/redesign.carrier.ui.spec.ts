import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { awardedTrip, book, bookPune, carrierPasses, refs, setPolicy, shipperHead } from './trips.helpers';
import { assignedTrip, deliveredByCarrier, freshFleet, loadedTrip, readyTrip } from './lr.helpers';

// The redesigned carrier desk: each row shows its next action, the list is remembered, tables search and sort,
// ETA quick picks, and phone cards.

const rowOf = (page: Page, number: string) => page.getByRole('table', { name: 'Shipments' }).getByRole('row').filter({ hasText: number });
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search shipments' });

test.describe('Carrier redesign', () => {
  test('each shipment row links to its next action for this user', async ({ page, request }) => {
    test.setTimeout(240_000);
    const anita = await shipperHead(request);
    const r = await refs(anita);
    await setPolicy(anita);
    const offer = await bookPune(anita, r);
    const won = await awardedTrip(request, anita, r, { pune: true });
    const assigned = await assignedTrip(request, anita, r);
    const ready = await readyTrip(request, anita, r);
    const delivered = await deliveredByCarrier(request, anita, r);

    await loginUi(page, USERS.carrier, '/carrier/shipments');
    for (const [trip, action] of [
      [offer, 'Reply'],
      [won, 'Assign truck'],
      [assigned, 'Issue LR'],
      [delivered, 'Upload POD'],
    ] as const) {
      const link = rowOf(page, trip.number).getByRole('link', { name: action, exact: true });
      await expect(link).toHaveAttribute('href', `/carrier/shipments/${trip.id}`);
    }
    // A running trip records its next step in place, so its action is a button.
    await expect(rowOf(page, ready.number).getByRole('button', { name: 'Update trip', exact: true })).toBeVisible();
  });

  test('accounts is not offered actions its role cannot take', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    await loginUi(page, USERS.carrierAccounts, '/carrier/shipments');
    await expect(rowOf(page, trip.number)).toBeVisible();
    await expect(rowOf(page, trip.number).getByRole('link', { name: 'Assign truck' })).toHaveCount(0);
  });

  test('search and tab survive opening a shipment and coming back by the breadcrumb', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    await loginUi(page, USERS.carrier, '/carrier/shipments');
    await page.getByRole('tab', { name: /Needs action/ }).click();
    await search(page).fill(trip.number);
    // A click anywhere on the row opens it, even before the search has reached the address bar.
    await rowOf(page, trip.number).getByText('Pune → Hyderabad').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Pune → Hyderabad' })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Shipments' }).click();
    await expect(page).toHaveURL(/tab=action/);
    await expect(page.getByRole('tab', { name: /Needs action/ })).toHaveAttribute('aria-selected', 'true');
    await expect(search(page)).toHaveValue(trip.number);
    await expect(page.getByTestId('load-count')).toHaveText('1 shown');
  });

  test('trucks can be searched and sorted', async ({ page, request }) => {
    const { truck } = await freshFleet(request);
    await loginUi(page, USERS.carrierTraffic, '/carrier/fleet');
    const table = page.getByRole('table', { name: 'Trucks' });
    const numbers = () => table.locator('tbody tr td:first-child > div:first-child').allTextContents();
    await expect(table).toBeVisible({ timeout: 60_000 });
    const all = (await numbers()).length;

    await page.getByRole('searchbox', { name: 'Search trucks' }).fill(truck.number.slice(-6));
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(table.locator('tbody tr')).toHaveCount(all);

    const header = table.getByRole('columnheader', { name: 'Truck no.' });
    const sorted = (await numbers()).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
    expect(await numbers()).toEqual(sorted);
    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(await numbers()).toEqual([...sorted].reverse());
  });

  test('an ETA quick pick fills the field and the trip starts with it', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await readyTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP' })).status()).toBe(200);
    await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
    const eta = page.getByLabel(/^Expected arrival at drop/);
    await expect(eta).toHaveValue('');
    await page.getByRole('group', { name: 'Quick arrival times' }).getByRole('button', { name: 'Tomorrow 09:00' }).click();
    await expect(eta).toHaveValue(/T09:00$/);
    await page.getByRole('button', { name: 'Loaded: start trip' }).click();
    await expect(page.getByRole('heading', { name: 'On the road' })).toBeVisible({ timeout: 60_000 });
  });

  test('on a phone the cards show number, lane, status and action without sideways scroll', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const anita = await shipperHead(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    await loginUi(page, USERS.carrier, '/carrier/shipments');
    const row = rowOf(page, trip.number);
    for (const item of [row.getByRole('link', { name: trip.number }), row.getByText('Pune → Hyderabad'), row.getByText('Won', { exact: true }), row.getByRole('link', { name: 'Assign truck' })]) {
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  const stepOf = async (request: APIRequestContext, id: string) => {
    const divya = await asUser(request, USERS.carrierTraffic);
    return (await (await divya.get(`/carrier/loads/${id}`)).json()).load;
  };

  test('Home records Reached pickup then Loaded without leaving the page', async ({ page, request }) => {
    test.setTimeout(180_000);
    const anita = await shipperHead(request);
    const trip = await readyTrip(request, anita, await refs(anita));
    await loginUi(page, USERS.carrierTraffic);
    await page.getByRole('button', { name: `Update trip ${trip.number}` }).click({ timeout: 60_000 });
    const dialog = page.getByRole('dialog', { name: `Update trip ${trip.number}` });
    // Close has the focus, so a stray Enter records nothing.
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Reached pickup' }).click();
    // Loading still needs its arrival time: the server refuses it empty.
    await dialog.getByRole('button', { name: 'Loaded: start trip' }).click();
    await expect(dialog.getByRole('alert').first()).toBeVisible();
    expect((await stepOf(request, trip.id)).panel).toBe('ready');
    await dialog.getByRole('button', { name: 'Tomorrow 09:00' }).click();
    // The refused try is the one expected console error.
    await dialog.getByRole('button', { name: 'Loaded: start trip' }).click();
    await expect(dialog).toHaveCount(0);
    expect((await stepOf(request, trip.id)).panel).toBe('transit');
    await expect(page).toHaveURL(/\/carrier$/);
  });

  test('a Shipments row records Reached drop, and a role that cannot is offered nothing', async ({ page, request, browser }) => {
    test.setTimeout(180_000);
    const anita = await shipperHead(request);
    const trip = await loadedTrip(request, anita, await refs(anita));
    await loginUi(page, USERS.carrierTraffic, '/carrier/shipments');
    await rowOf(page, trip.number).getByRole('button', { name: 'Update trip' }).click({ timeout: 60_000 });
    await page.getByRole('dialog').getByRole('button', { name: 'Reached drop' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rowOf(page, trip.number)).toContainText('Reached drop: record the delivery');

    const accounts = await browser.newPage();
    await loginUi(accounts, USERS.carrierAccounts, '/carrier/shipments');
    await expect(rowOf(accounts, trip.number)).toBeVisible();
    await expect(rowOf(accounts, trip.number).getByRole('button', { name: 'Update trip' })).toHaveCount(0);
    await accounts.goto('/carrier');
    await expect(accounts.getByRole('heading', { name: 'Needs your action' })).toBeVisible();
    await expect(accounts.getByRole('heading', { name: 'Trips to update' })).toHaveCount(0);
    await accounts.close();
  });

  test('the header search opens a truck by its number and a driver by mobile', async ({ page, request }) => {
    const { truck, driver } = await freshFleet(request);
    await loginUi(page, USERS.carrierTraffic);
    const box = page.getByRole('textbox', { name: 'Search all shipments' });
    const results = page.getByRole('listbox', { name: 'Quick results' });
    await box.fill(truck.number.replace(/\s/g, '').toLowerCase());
    await results.getByRole('option').filter({ hasText: truck.number }).click();
    await expect(page.getByRole('dialog')).toContainText(truck.number, { timeout: 60_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).not.toHaveURL(/open=/);

    const mobile = (await (await (await asUser(request, USERS.carrier)).get('/carrier/drivers')).json()).drivers.find((d: { id: string }) => d.id === driver.id).phone as string;
    await box.fill(mobile.slice(-10));
    await results.getByRole('option').filter({ hasText: driver.name }).click();
    await expect(page.getByRole('dialog')).toContainText(driver.name);
  });

  test('an offer the carrier can no longer see is not asked for', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const trip = await book(anita, r);
    await carrierPasses(request, trip.number, r.deccan); // Kaveri is offered it and notified
    const later = new Date(Date.now() + 5.5 * 3600_000 + 2 * 86400_000).toISOString().slice(0, 10);
    expect((await anita.patch(`/trips/${trip.id}`, { pickupDate: later })).status()).toBe(200); // offers restart elsewhere
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.get(`/carrier/loads/${trip.id}`)).status()).toBe(404);
    const asked: string[] = [];
    page.on('request', (q) => q.url().includes(`/carrier/loads/${trip.id}`) && asked.push(q.url()));
    const listed = page.waitForResponse((res) => res.url().includes('/carrier/loads?group=all'), { timeout: 60_000 });
    await loginUi(page, USERS.carrierTraffic);
    await listed;
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual([]);
  });
});

