import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { bookPune, carrierAccepts, refs, shipperHead } from './trips.helpers';

const SHOTS = 'test-results/shots';
const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const docs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };
const rgb = (c: string) => c.match(/\d+/g)!.slice(0, 3).map(Number);

test.describe('Driver leave and the availability colours', () => {
  test('mark leave from Fleet → Drivers; the page shows assigned in red, free plain, leave disabled', async ({ page, request }) => {
    const divya = await asUser(request, USERS.carrierTraffic);
    const mk = async (label: string) =>
      (await (await divya.post('/carrier/drivers', { name: `${label} ${uniq()}`, phone: `+9187${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, licenceNumber: `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`, licenceClass: 'HGV', licenceExpiry: day(700) })).json()).driver as { id: string; name: string };
    const away = await mk('Away Driver');
    const busyDriver = await mk('Busy Driver');
    const truck = (await (await divya.post('/carrier/trucks', { number: `TN${10 + Math.floor(Math.random() * 89)}LU${1000 + Math.floor(Math.random() * 8999)}`, truckType: '32ft SXL', ownership: 'OWN', capacityKg: 3000, usualDriverId: busyDriver.id, ...docs })).json()).truck as { id: string };
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { pickupDate: day(5), reportingAt: `${day(5)}T09:00`, weightTonnes: 2.9 });
    expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/assign`, { truckId: truck.id, driverId: busyDriver.id })).status()).toBe(200);

    // Mark leave in the driver's drawer.
    await loginUi(page, USERS.carrierTraffic, '/carrier/fleet?tab=drivers');
    await page.getByRole('button', { name: `Open ${away.name}` }).click();
    const box = page.getByTestId('driver-leave');
    await expect(box).toContainText('No leave planned');
    await box.getByTestId('leave-from').fill(day(5));
    await box.getByTestId('leave-to').fill(day(6));
    await box.getByTestId('leave-reason').fill('Family function');
    await box.getByTestId('leave-save').click();
    await expect(page.getByTestId('driver-leave-list')).toContainText('Family function');

    await page.goto('/carrier/fleet/availability');
    await page.getByRole('tab', { name: /^Drivers/ }).click();
    await page.getByTestId('avail-at').fill(`${day(5)}T10:00`);
    const leaveRow = page.getByTestId('avail-row').filter({ hasText: away.name }).last();
    await expect(leaveRow).toHaveAttribute('data-status', 'LEAVE', { timeout: 30_000 });
    await expect(leaveRow).toHaveAttribute('aria-disabled', 'true');
    await expect(leaveRow).toContainText('On leave until');
    await expect(leaveRow.getByTestId('avail-strip').locator('[data-status="LEAVE"]').first()).toHaveAttribute('aria-disabled', 'true');
    const busyRow = page.getByTestId('avail-row').filter({ hasText: busyDriver.name }).last();
    await expect(busyRow).toHaveAttribute('data-status', 'BUSY');
    await expect(busyRow).toContainText('Assigned');
    const [r, g] = rgb(await busyRow.getByTestId('avail-busy-cell').first().evaluate((el) => getComputedStyle(el).backgroundColor));
    expect(r).toBeGreaterThan(g + 10); // red-tinted
    // A free driver is plain white, with the word Free.
    const free = page.getByTestId('avail-row').and(page.locator('[data-status="FREE"]')).first();
    await expect(free).toContainText('Free');
    expect(await free.locator('li > span').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
    await expect(page.getByTestId('avail-legend')).toContainText('On leave');
    await page.screenshot({ path: `${SHOTS}/availability-colours-1440.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByTestId('avail-at').fill(`${day(5)}T10:00`);
    await expect(leaveRow).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/availability-colours-390.png`, fullPage: true });

    // Cancelling the leave frees the driver again.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/carrier/fleet?tab=drivers');
    await page.getByRole('button', { name: `Open ${away.name}` }).click();
    await page.getByRole('button', { name: /Cancel leave from/ }).click();
    await expect(page.getByTestId('driver-leave')).toContainText('No leave planned');
  });
});
