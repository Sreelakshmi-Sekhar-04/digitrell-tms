import { USERS, expect, loginUi, test } from './helpers';
import { chooseMethod, chooseRoute, field, openBooking, pickTruck } from './booking.form.helpers';
import { PRIYA } from './lr.helpers';
import { awardedTrip, book, bookPune, integration, ownLane, refs, setPolicy, shipperHead, tomorrow } from './trips.helpers';

/** The redesigned shipper screens: bulk approval, the list's row menu, filters and sorting, search and the combobox. */
test.describe('Shipper redesign', () => {
  test('bulk approve lists each item and the total; an item above the limit cannot be selected', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    await setPolicy(anita);
    // Two delivered shipments with their invoices waiting: ₹38,500 is within Priya's limit (seed: ₹40,000), ₹43,800 is not.
    const invoiced = async (pune: boolean, freight: number) => {
      const trip = pune ? await awardedTrip(request, anita, r, { pune }) : await awardedTrip(request, anita, r);
      expect((await integration.truck(request, trip.number)).status()).toBe(200);
      await integration.event(request, trip.number, 'REACHED_PICKUP');
      await integration.event(request, trip.number, 'LOADED', { eta: new Date(Date.now() + 86400_000).toISOString() });
      expect((await integration.delivered(request, trip.number, 220, 0)).status()).toBe(200);
      await integration.pod(request, trip.number);
      const number = `INV-R${freight}-${Date.now() % 1e6}`;
      expect((await integration.invoice(request, trip.number, { number, freight })).status()).toBe(200);
      return { id: trip.id, number };
    };
    const under = await invoiced(true, 38500);
    const over = await invoiced(false, 43800);

    await loginUi(page, PRIYA, '/approvals');
    const tick = (n: string) => page.getByRole('checkbox', { name: `Select ${n}`, exact: true });
    await expect(tick(under.number)).toBeEnabled();
    await expect(tick(over.number)).toBeDisabled();
    await tick(under.number).check();
    await page.getByRole('button', { name: 'Approve 1 selected · ₹38,500' }).click();
    const dialog = page.getByRole('dialog', { name: 'Approve 1 item?' });
    await expect(dialog.getByRole('list', { name: 'Items to approve' })).toContainText(under.number);
    await expect(dialog).not.toContainText(over.number);
    await dialog.getByRole('button', { name: 'Approve 1', exact: true }).click();
    const done = page.getByRole('dialog', { name: '1 of 1 approved' });
    await expect(done).toContainText('Approved');
    await done.getByRole('button', { name: 'Done' }).click();
    await expect(tick(under.number)).toHaveCount(0);
    await expect(tick(over.number)).toBeDisabled();
    expect((await (await anita.get(`/trips/${under.id}`)).json()).trip.invoice.status).toBe('APPROVED');
  });

  test('Select all leaves out an invoice with a failed check; ticked by hand, the dialog shows the failed check', async ({ page, request }) => {
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const trip = await awardedTrip(request, anita, await refs(anita));
    expect((await integration.truck(request, trip.number)).status()).toBe(200);
    await integration.event(request, trip.number, 'REACHED_PICKUP');
    await integration.event(request, trip.number, 'LOADED', { eta: new Date(Date.now() + 86400_000).toISOString() });
    expect((await integration.delivered(request, trip.number, 220, 0)).status()).toBe(200);
    await integration.pod(request, trip.number);
    const number = `INV-F${Date.now() % 1e6}`;
    // More than the awarded rate, so the freight check fails.
    expect((await integration.invoice(request, trip.number, { number, freight: 99000 })).status()).toBe(200);

    await loginUi(page, USERS.shipperHead, '/approvals');
    const box = page.getByRole('checkbox', { name: `Select ${number}`, exact: true });
    await expect(box).toBeEnabled();
    await expect(page.getByText(/with a failed check, select (it|them) by hand/)).toBeVisible();
    const all = page.getByRole('checkbox', { name: 'Select all' });
    if (await all.isEnabled()) await all.check();
    await expect(box).not.toBeChecked();
    if (await all.isEnabled()) await all.uncheck();
    await box.check();
    await page.getByRole('button', { name: /^Approve 1 selected/ }).click();
    await expect(page.getByRole('dialog', { name: 'Approve 1 item?' }).getByRole('list', { name: 'Items to approve' })).toContainText(/Check: /);
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('Repeat this shipment in the row menu fills the form and leaves the method unchosen', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita));
    await loginUi(page, USERS.shipperHead, '/shipments');
    await page.getByRole('textbox', { name: 'Search shipments' }).fill(trip.number);
    await expect(page).toHaveURL(new RegExp(`q=${trip.number}`));
    await page.getByRole('button', { name: `Actions for ${trip.number}` }).click();
    await page.getByRole('menuitem', { name: 'Repeat this shipment' }).click();
    await expect(page).toHaveURL(new RegExp(`/shipments/new\\?repeat=${trip.id}`));
    await expect(page.getByText('Filled in from your recent shipment. Choose how to book it to continue.')).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Contract/ })).not.toBeChecked();
    await expect(page.getByRole('radio', { name: /^Broadcast/ })).not.toBeChecked();
    await chooseMethod(page, 'Contract');
    await expect(field(page, 'Pickup')).toHaveValue(/Chakan Warehouse/);
    await expect(field(page, 'Delivery')).toHaveValue(/Medchal DC/);
    await expect(field(page, 'Material name')).toHaveValue('Spices (packed)');
  });

  test('tab, search and sort survive opening a shipment and returning', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await book(anita, await refs(anita));
    await loginUi(page, USERS.shipperHead, `/shipments?q=${trip.number}&sort=pickup&dir=asc`);
    await page.getByRole('link', { name: trip.number, exact: true }).click();
    await expect(page.getByRole('heading', { name: new RegExp('Chennai') }).first()).toBeVisible();
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Shipments' }).click();
    await expect(page).toHaveURL(new RegExp(`q=${trip.number}`));
    await expect(page).toHaveURL(/sort=pickup/);
    await expect(page.getByRole('textbox', { name: 'Search shipments' })).toHaveValue(trip.number);
    await expect(page.getByRole('link', { name: trip.number, exact: true })).toBeVisible();
  });

  test('the Pickup header sorts the list by pickup date', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const day = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);
    await book(anita, r, { pickupDate: day(5), reportingAt: `${day(5)}T09:00` });
    await book(anita, r, { pickupDate: day(2), reportingAt: `${day(2)}T09:00` });
    const sorted = (await (await anita.get('/trips?sort=pickup&dir=asc')).json()).trips as { number: string; pickupDate: string }[];
    const dates = sorted.map((t) => t.pickupDate).filter(Boolean);
    expect(dates).toEqual([...dates].sort());
    // An unknown sort is ignored, not an error.
    expect((await anita.get('/trips?sort=password&dir=sideways')).status()).toBe(200);

    await loginUi(page, USERS.shipperHead, '/shipments');
    await page.getByRole('button', { name: 'Pickup', exact: true }).click();
    await expect(page).toHaveURL(/sort=pickup&dir=asc/);
    await expect(page.getByRole('columnheader', { name: 'Pickup' })).toHaveAttribute('aria-sort', 'ascending');
    const first = sorted.slice(0, 3).map((t) => t.number);
    await expect(page.locator('tbody tr a').filter({ hasText: /^SH-/ }).first()).toHaveText(first[0]);
    const shown = await page.locator('tbody tr a').filter({ hasText: /^SH-\d+$/ }).allInnerTexts();
    expect(shown.slice(0, 3)).toEqual(first);
  });

  test('master data search narrows the table, from the box or the address', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/masters?tab=carriers');
    await page.getByRole('searchbox', { name: 'Search carriers' }).fill('kaveri');
    await expect(page.getByRole('row', { name: /Kaveri Roadlines/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /NorthStar Logistics/ })).toHaveCount(0);
    await page.goto('/masters?tab=carriers&q=NorthStar');
    await expect(page.getByRole('searchbox', { name: 'Search carriers' })).toHaveValue('NorthStar');
    await expect(page.getByRole('row', { name: /Kaveri Roadlines/ })).toHaveCount(0);
  });

  test('the location combobox works from the keyboard', async ({ page }) => {
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    const pickup = field(page, 'Pickup');
    await pickup.fill('Ambattur');
    await expect(page.getByRole('option', { name: 'Ambattur DC, Chennai', exact: true })).toBeVisible();
    await pickup.press('Enter');
    await expect(pickup).toHaveValue('Ambattur DC, Chennai');
    // Delivery is empty, so its list opens with focus on it; Escape closes it.
    await expect(field(page, 'Delivery')).toBeFocused();
    await expect(page.getByRole('listbox', { name: 'Delivery options' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await pickup.press('ArrowDown');
    await expect(page.getByRole('listbox')).toBeVisible();
    await pickup.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(pickup).toHaveValue('Ambattur DC, Chennai');
  });

  test('a route and goods shipped before bring their time, quantity, unit and weight; an empty form has none', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const goods = 'Ragi flour sacks';
    await book(anita, await refs(anita), { reportingAt: `${tomorrow()}T14:30`, materials: [{ name: goods, packageQty: 25, packageUnit: 'Sacks' }], weightTonnes: 11 });
    const habits = await (await anita.get('/bookings/suggestions')).json();
    expect(habits.routes.find((r: { lane: string }) => r.lane === 'Chennai → Bengaluru').lastTime).toBe('14:30');

    await openBooking(page);
    await chooseMethod(page, 'Broadcast');
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await pickTruck(page, '32ft MXL');
    await expect(field(page, 'Reporting time')).toHaveValue(`${tomorrow()}T14:30`);
    await expect(page.getByText('Time used last on this route. Change it if needed.')).toBeVisible();
    await expect(field(page, 'Qty')).toHaveValue('');
    await expect(page.getByLabel(/^Unit/).first()).toHaveValue('Sacks'); // the unit used last

    // Only the usual goods are offered for autofill: the most frequent six, so this one is typed in full.
    const known = (habits.goods as { material: string; packageQty: number; packageUnit: string }[])[0]!;
    await field(page, 'Material name').fill(known.material);
    await expect(field(page, 'Qty')).toHaveValue(String(known.packageQty));
    await expect(page.getByLabel(/^Unit/).first()).toHaveValue(known.packageUnit);
    await expect(field(page, 'Total weight (declared)')).not.toHaveValue('');

    // Cleared by hand, the time stays cleared and is still required.
    await field(page, 'Reporting time').fill('');
    await expect(field(page, 'Reporting time')).toHaveValue('');
    await page.getByRole('button', { name: 'Clear' }).click();
    await chooseMethod(page, 'Broadcast');
    await expect(field(page, 'Pickup')).toHaveValue('');
  });

  test('the only contracted carrier is ticked with the reason; several are never ticked', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const one = await ownLane(anita, 1);
    const places = (await (await anita.get('/addresses')).json()).addresses as { id: string; name: string; city: string }[];
    const label = (id: string) => places.filter((a) => a.id === id).map((a) => `${a.name}, ${a.city}`)[0]!;

    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, label(one.booking.pickupAddressId), label(one.booking.dropAddressId));
    await pickTruck(page, '19ft');
    const box = page.getByTestId('finalize-carrier').getByRole('checkbox');
    await expect(box).toHaveCount(1);
    await expect(box).toBeChecked();
    await expect(page.getByTestId('auto-ticked')).toContainText('the only carrier on contract');
    await box.uncheck(); // and it stays unticked
    await expect(page.getByTestId('auto-ticked')).toHaveCount(0);
    await expect(box).not.toBeChecked();

    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await pickTruck(page, '32ft MXL');
    await expect(page.getByTestId('finalize-carrier').nth(1)).toBeVisible();
    await expect(page.getByTestId('finalize-carrier').getByRole('checkbox', { checked: true })).toHaveCount(0);
  });
});
