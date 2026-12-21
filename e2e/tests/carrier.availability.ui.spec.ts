import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { bookPune, carrierAccepts, refs, shipperHead } from './trips.helpers';

const SHOTS = 'test-results/shots';
const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const docs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };

test.describe('Truck and driver availability page', () => {
  test('date change updates the rows, a busy cell opens its shipment, the phone page does not scroll sideways', async ({ page, request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const d = (await (await vijay.post('/carrier/drivers', { name: `Page Driver ${uniq()}`, phone: `+9189${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, licenceNumber: `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`, licenceClass: 'HGV', licenceExpiry: day(700) })).json()).driver as { id: string; name: string };
    const t = (await (await vijay.post('/carrier/trucks', { number: `TN${10 + Math.floor(Math.random() * 89)}PG${1000 + Math.floor(Math.random() * 8999)}`, truckType: '32ft SXL', ownership: 'OWN', capacityKg: 6000, usualDriverId: d.id, ...docs })).json()).truck as { id: string; number: string };
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { pickupDate: day(9), reportingAt: `${day(9)}T09:00`, weightTonnes: 5.9 });
    expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(200);
    const formatted = ((await (await vijay.get('/carrier/fleet/availability?days=1')).json()).trucks as { id: string; number: string }[]).find((x) => x.id === t.id)!.number;

    await loginUi(page, USERS.carrier, '/carrier/fleet');
    await page.getByTestId('fleet-availability-link').click();
    await expect(page).toHaveURL(/\/carrier\/fleet\/availability/);
    const row = page.getByTestId('avail-row').filter({ hasText: formatted });
    await expect(page.getByTestId('avail-counts')).toContainText('trucks free');

    // On the trip's pickup day the truck and its driver are busy; two weeks on they are free.
    await page.getByTestId('avail-at').fill(`${day(9)}T10:00`);
    await expect(row).toContainText('Assigned', { timeout: 30_000 });
    await expect(row).toContainText(trip.number);
    await page.getByRole('tab', { name: /^Drivers/ }).click();
    await expect(page).toHaveURL(/tab=drivers/);
    const driverRow = page.getByTestId('avail-row').filter({ hasText: d.name }).last();
    await expect(driverRow).toContainText('Assigned');
    await page.getByRole('tab', { name: /^Trucks/ }).click();
    const busyCounts = (await page.getByTestId('avail-counts').textContent()) ?? '';
    await page.screenshot({ path: `${SHOTS}/availability-1440.png`, fullPage: true });
    await page.getByTestId('avail-at').fill(`${day(16)}T10:00`);
    await expect(row).toContainText('Free', { timeout: 30_000 });
    expect((await page.getByTestId('avail-counts').textContent()) ?? '').not.toBe(busyCounts);

    // Free only, and a type filter.
    await page.getByTestId('avail-status-FREE').click();
    await expect(page.getByTestId('avail-row').filter({ hasText: 'Assigned' })).toHaveCount(0);
    await page.getByTestId('avail-type').selectOption('32ft MXL');
    await expect(page.getByTestId('avail-row').filter({ hasText: formatted })).toHaveCount(0);
    await page.getByTestId('avail-type').selectOption('');
    await page.getByTestId('avail-clear').click();

    // A busy cell opens the shipment (reachable by keyboard: it is a link).
    await page.getByTestId('avail-at').fill(`${day(9)}T10:00`);
    await expect(row).toContainText('Assigned', { timeout: 30_000 });
    const cell = row.getByTestId('avail-busy-cell').first();
    await cell.focus();
    await expect(cell).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/carrier/shipments/${trip.id}`));

    // Phone: the strip scrolls inside its own box; the page itself never scrolls sideways.
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/carrier/fleet/availability');
      await page.getByTestId('avail-at').fill(`${day(9)}T10:00`);
      await expect(page.getByTestId('avail-row').filter({ hasText: formatted })).toContainText('Assigned', { timeout: 30_000 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over).toBeLessThanOrEqual(0);
      const strip = page.getByTestId('avail-scroll');
      expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      if (width === 390) await page.screenshot({ path: `${SHOTS}/availability-390.png`, fullPage: true });
    }
  });
});
