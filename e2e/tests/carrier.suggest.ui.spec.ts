import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { bookPune, refs, shipperHead } from './trips.helpers';

const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const validDocs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };

test.describe('Carrier: new load alert and suggested truck and driver', () => {
  test('shipper books → carrier sees a pop-up once, View opens the load; accepting leads to the assign form with the suggestion filled', async ({ page, request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const mk = async (over: Record<string, unknown>) => {
      const suffix = `${10 + Math.floor(Math.random() * 89)}UI${1000 + Math.floor(Math.random() * 8999)}`;
      return (await (await vijay.post('/carrier/trucks', { number: `TN${suffix}`, truckType: '32ft SXL', ownership: 'OWN', capacityKg: 8100, ...validDocs, ...over })).json()).truck;
    };
    const dr = async () =>
      (await (await vijay.post('/carrier/drivers', { name: `Alert Driver ${uniq()}`, phone: `+9193${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, licenceNumber: `TN09${String(Math.floor(Math.random() * 1e11)).padStart(11, '0')}`, licenceClass: 'HGV', licenceExpiry: day(700) })).json()).driver;
    const usual = await dr();
    const other = await dr();
    const t = await mk({ usualDriverId: usual.id });

    await loginUi(page, USERS.carrier, '/carrier');
    await expect(page.getByRole('heading', { name: /^(Good|Hello)/ })).toBeVisible({ timeout: 60_000 });

    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { weightTonnes: 8 });
    const toast = page.getByRole('status').filter({ hasText: trip.number });
    await expect(toast).toBeVisible({ timeout: 40_000 });
    await expect(toast).toContainText('→');
    await expect(toast).toContainText('reply by');
    await toast.getByTestId('toast-action').click();
    await expect(page).toHaveURL(new RegExp(`/carrier/shipments/${trip.id}$`));

    // Marked read when View is used.
    await expect
      .poll(async () => {
        const feed = await (await vijay.get('/notifications')).json();
        return feed.notifications.find((n: { tripId: string }) => n.tripId === trip.id)?.read;
      })
      .toBe(true);

    // After a refresh it is not shown again; Home lists the waiting offer at the top.
    const feedSeen = page.waitForResponse((r) => r.url().endsWith('/notifications') && r.status() === 200);
    await page.goto('/carrier');
    await feedSeen;
    // Home lists the earliest-deadline offers (at most 5) and links to all of them.
    await expect(page.getByTestId('home-offers')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('home-offers').getByRole('link', { name: 'View' }).first()).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: trip.number })).toHaveCount(0);

    // Accept from the load page: the assign form opens with the suggested truck and its usual driver.
    await page.goto(`/carrier/shipments/${trip.id}`);
    await page.getByRole('button', { name: /^Accept/ }).click();
    await expect(page.getByRole('heading', { name: /^You won this shipment/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel(/^Truck/)).toHaveValue(t.id);
    await expect(page.getByLabel(/^Driver( \*)?$/)).toHaveValue(usual.id);
    await expect(page.getByTestId('assign-suggestion')).toContainText(`Suggested: Free 32ft SXL`);
    await expect(page.getByTestId('assign-suggestion')).toContainText(usual.name);

    // Still editable: pick the other driver, and the suggestion is offered back.
    await page.getByLabel(/^Driver( \*)?$/).selectOption(other.id);
    await expect(page.getByTestId('assign-use-suggestion')).toBeVisible();
    await page.getByRole('button', { name: 'Assign truck and driver' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Truck and driver assigned.' })).toBeVisible();
    await expect(page.getByText(other.name).first()).toBeVisible();
  });
});
