import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { awardedTrip, bookPune, refs, setPolicy, shipperHead } from './trips.helpers';
import { assignedTrip, deliveredByCarrier, freshFleet, readyTrip } from './lr.helpers';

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
      [ready, 'Update trip'],
      [delivered, 'Upload POD'],
    ] as const) {
      const link = rowOf(page, trip.number).getByRole('link', { name: action, exact: true });
      await expect(link).toHaveAttribute('href', `/carrier/shipments/${trip.id}`);
    }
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
});
