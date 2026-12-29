import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { giveFleet } from './fleet.helpers';
import { awardedTrip, book, refs, shipperHead } from './trips.helpers';
import { apiSuggested, dayIn, ownRoute, world, type Suggested } from './assistant.booking-steps.helpers';
import { carrierRow, carrierRows, chooseMethod, chooseRoute, field, fillChennaiBooking, fillDetails, openBooking, pickTruck, shot, suggestedTrucks, tickContract, truckSuggestion, pickPlace } from './booking.form.helpers';

/**
 * Book a shipment page: 1 method, 2 route, 3 the suggested trucks for that method and route, 4 details with the date and
 * (Contract) the carriers with a rate, then Review. The same rule as the chat (booking-trucks.utils.ts); the chat is in
 * assistant.booking-steps.ui.spec.ts. Own cities, carriers and contracts come from world() so counts never depend on other specs.
 */
type Client = Awaited<ReturnType<typeof asUser>>;
const headings = (page: Page) => page.getByTestId('booking-group').locator('h2');
const tripCount = async (c: Client) => ((await (await c.get('/trips?days=0')).json()) as { total: number }).total; // the list is paged: count by total
const review = (page: Page) => page.getByRole('button', { name: 'Review and confirm' });
const contract = (page: Page) => page.getByRole('radio', { name: /^Contract/ });
const broadcast = (page: Page) => page.getByRole('radio', { name: /^Broadcast/ });
const picked = (page: Page, truck: string) => truckSuggestion(page, truck).getByRole('radio');

/** The trucks on screen are exactly what the route-availability API gives for this method and route, with the carriers counted. */
async function expectSuggested(page: Page, expected: Suggested) {
  await expect.poll(async () => (await suggestedTrucks(page)).sort(), { timeout: 20_000 }).toEqual([...expected.keys()].sort());
  for (const [name, e] of expected) await expect(truckSuggestion(page, name)).toContainText(`${e.carriers} carrier${e.carriers === 1 ? '' : 's'}`);
}

test.describe('Book a shipment: method, route, suggested trucks, details', () => {
  test('the method is asked first; Contract shows no carrier or contract, the route comes next', async ({ page }) => {
    await openBooking(page);
    await expect(headings(page)).toHaveText(['How would you like to book your shipment?']);
    await expect(contract(page)).not.toBeChecked();
    await expect(broadcast(page)).not.toBeChecked();
    await expect(page.getByText('shared with eligible carriers when you confirm')).toBeVisible();
    await expect(review(page)).toHaveCount(0);
    await expect(field(page, 'Pickup')).toHaveCount(0);
    await shot(page, '01-method.png');

    await chooseMethod(page, 'Contract');
    // 2a: no carrier, contract, checkbox or search; only the route group is added.
    await expect(headings(page)).toHaveText(['How would you like to book your shipment?', 'Route']);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByTestId('finalize-carrier')).toHaveCount(0);
    await expect(page.getByTestId('contract-row')).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Your contracts' })).toHaveCount(0);
    await expect(page.getByLabel('Search contracts')).toHaveCount(0);
    await expect(field(page, 'Pickup')).toBeVisible();
    await expect(field(page, 'Total weight (declared)')).toHaveCount(0);
    await chooseMethod(page, 'Broadcast');
    await expect(headings(page)).toHaveText(['How would you like to book your shipment?', 'Route']);
  });

  test('the suggested trucks equal GET route-availability for the method and route; they differ by method and by route; a truck not on the route is not offered', async ({ page, request }) => {
    const w = await world(request);
    const contractD = await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.drop.id);
    const broadcastD = await apiSuggested(w.anita, 'BROADCAST', w.pickup.id, w.drop.id);
    const contractO = await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.otherDrop.id);
    expect([...contractD.keys()].sort()).toEqual(['19ft', '32ft MXL']);
    expect([...broadcastD.keys()].sort()).toEqual(['19ft', '32ft MXL', '32ft SXL']);
    expect([...contractO.keys()]).toEqual(['32ft MXL']);

    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, w.from, w.to);
    await expect(headings(page)).toHaveText(['How would you like to book your shipment?', 'Route', 'Truck type']);
    await expectSuggested(page, contractD);
    await expect(truckSuggestion(page, '32ft SXL')).toHaveCount(0);
    await expect(truckSuggestion(page, '19ft')).toContainText('from ₹25,000');
    await expect(page.getByTestId('finalize-carrier')).toHaveCount(0); // the carriers wait for the truck

    await pickPlace(page, 'Delivery', w.toOther);
    await expectSuggested(page, contractO);
    await expect(truckSuggestion(page, '19ft')).toHaveCount(0);

    await pickPlace(page, 'Delivery', w.to);
    await expectSuggested(page, contractD);
    await broadcast(page).check();
    await expectSuggested(page, broadcastD);
    await expect(truckSuggestion(page, '32ft SXL')).not.toContainText('from ₹'); // no contract rate for a broadcast-only carrier
    await expect(truckSuggestion(page, '19ft')).toContainText('2 carriers');
  });

  test('Contract step 4 lists only carriers with a rate for the route, truck and date, none ticked; Review with none ticked says so; only the ticked are offered', async ({ page, request }) => {
    const w = await world(request);
    const later = await w.carrier('Latestart');
    giveFleet([later.id]); // booking asks only carriers with a free truck and driver
    await w.card(later.id, [w.line(21000)], { validFrom: dayIn(5) });
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, w.from, w.to);
    await pickTruck(page, '32ft MXL');
    await fillDetails(page, '10');
    const lane = async (date: string) => {
      const q = new URLSearchParams({ pickupAddressId: w.pickup.id, dropAddressId: w.drop.id, truckType: '32ft MXL', pickupDate: date });
      return ((await (await w.anita.get(`/bookings/lane-info?${q}`)).json()) as { contract: { carriers: { name: string; rate: number }[] } }).contract.carriers;
    };
    const names = async () => (await carrierRows(page).evaluateAll((els) => els.map((e) => (e.querySelector('label span.font-semibold') as HTMLElement | null)?.textContent?.trim() ?? ''))).sort();
    const tomorrow = await lane(dayIn(1));
    expect(tomorrow.map((c) => c.name).sort()).toEqual([w.a.name, w.b.name].sort()); // Charlie has no 32ft MXL rate; Latestart has not started
    await expect.poll(names, { timeout: 20_000 }).toEqual([w.a.name, w.b.name].sort());
    for (const c of tomorrow) await expect(carrierRow(page, c.name)).toContainText(`₹${c.rate.toLocaleString('en-IN')}`);
    await expect(page.getByRole('group', { name: 'Carriers on contract for this route' }).getByRole('checkbox', { checked: true })).toHaveCount(0);

    // Review with none ticked: the message, no review, nothing created.
    await review(page).click();
    await expect(page.getByText('Tick at least one carrier to offer the load to.').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toHaveCount(0);

    // A later pickup date lists the carrier whose contract has started by then; ticks made earlier stay.
    await tickContract(page, w.a.name);
    await field(page, 'Pickup date').fill(dayIn(10));
    const tenth = await lane(dayIn(10));
    expect(tenth.map((c) => c.name)).toContain(later.name);
    await expect.poll(names, { timeout: 20_000 }).toEqual(tenth.map((c) => c.name).sort());
    await expect(carrierRow(page, w.a.name).getByRole('checkbox')).toBeChecked();
    await expect(carrierRow(page, later.name).getByRole('checkbox')).not.toBeChecked();

    await review(page).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: w.a.name })).toBeVisible();
    await expect(page.getByText(w.b.name)).toHaveCount(0);
    await expect(page.getByText(later.name)).toHaveCount(0);
  });

  test('Contract end to end: the trucks come before the carriers; only the two ticked carriers are offered the load', async ({ page, request }) => {
    const anita = await shipperHead(request);
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await expect(truckSuggestion(page, '32ft MXL')).toContainText('from ₹43,800');
    await shot(page, '02-trucks.png');
    await pickTruck(page, '32ft MXL');
    await fillDetails(page, '14');
    await expect(carrierRows(page)).toHaveCount(3);
    await tickContract(page, 'Deccan Freight Carriers');
    await tickContract(page, 'Kaveri Roadlines');
    await expect(carrierRow(page, 'Kaveri Roadlines')).toContainText('₹44,500');
    await expect(headings(page)).toHaveText(['How would you like to book your shipment?', 'Route', 'Truck type', 'Shipment details and carriers']);
    await shot(page, '03-details.png');
    await review(page).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByTestId('preview-method')).toContainText('Contract');
    await expect(page.getByText('₹44,500').first()).toBeVisible();
    await expect(page.getByTestId('preview-availability')).toContainText(/free 32ft MXL trucks? at|No free 32ft MXL trucks at|Free trucks are not known/);
    await shot(page, '04-review.png');
    await page.getByRole('button', { name: 'Confirm and offer the shipment' }).click();
    await expect(page).toHaveURL(new RegExp('/shipments/(?!new)[a-z0-9]+$'), { timeout: 60_000 });
    const t = (await (await anita.get(`/trips/${page.url().split('/').pop()}`)).json()).trip;
    expect(t.sourcingMode).toBe('CONTRACT');
    expect(t.quotes.map((x: { carrier: string; amount: number }) => [x.carrier, x.amount]).sort()).toEqual([['Deccan Freight Carriers', 43800], ['Kaveri Roadlines', 44500]]);
  });

  test('Broadcast end to end: nothing exists before Confirm, a double click books once, the trip asks exactly the carriers shown', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const before = await tripCount(anita);
    await fillChennaiBooking(page, 'Broadcast');
    const shown = Number((await page.getByText(/This request will be sent to \d+ carriers?/).textContent())!.match(/\d+/)![0]);
    expect(shown).toBeGreaterThan(0);
    await review(page).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByTestId('preview-method')).toContainText('Broadcast');
    await expect(page.getByText(`${shown} carriers`, { exact: true })).toBeVisible();
    expect(await tripCount(anita), 'a review creates nothing').toBe(before);
    await page.getByRole('button', { name: 'Edit' }).click();
    expect(await tripCount(anita)).toBe(before);
    await review(page).click();
    let posts = 0;
    await page.route((u) => u.pathname.endsWith('/api/bookings'), async (route) => {
      if (route.request().method() === 'POST') posts += 1;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Confirm and request quotes' }).dblclick();
    await expect(page).toHaveURL(new RegExp('/shipments/(?!new)[a-z0-9]+$'), { timeout: 60_000 });
    const t = (await (await anita.get(`/trips/${page.url().split('/').pop()}`)).json()).trip;
    expect(t.quotes).toHaveLength(shown);
    expect(posts).toBe(1);
    expect(await tripCount(anita)).toBe(before + 1);
  });
});

test.describe('When Confirm fails', () => {
  test.use({ allowedConsole: /status of 500/ }); // the failure is made on purpose

  test('a failed Confirm books nothing and the form is kept; trying again books once', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const before = await tripCount(anita);
    await fillChennaiBooking(page, 'Broadcast');
    await review(page).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    let calls = 0;
    await page.route((u) => u.pathname.endsWith('/api/bookings'), async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      calls += 1;
      if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Something broke' }) });
      return route.continue();
    });
    await page.getByRole('button', { name: 'Confirm and request quotes' }).click();
    await expect(page.getByRole('alert').filter({ hasText: /Something broke|went wrong/ })).toBeVisible();
    expect(await tripCount(anita)).toBe(before);
    await expect(field(page, 'Material name')).toHaveValue('Biscuits (packed cartons)'); // everything typed is still there
    await expect(picked(page, '32ft MXL')).toBeChecked();
    await review(page).click();
    await page.getByRole('button', { name: 'Confirm and request quotes' }).click();
    await expect(page).toHaveURL(new RegExp('/shipments/(?!new)[a-z0-9]+$'), { timeout: 60_000 });
    expect(await tripCount(anita)).toBe(before + 1);
  });
});

test.describe('No truck for the route', () => {
  test('a message with Change route and, only when it reaches someone, a Switch to the other method', async ({ page, request }) => {
    const w = await ownRoute(request);
    const lone = await w.carrier('Laneonly');
    expect((await w.anita.post('/lanes', { origin: w.o, destination: w.other, truckType: '32ft MXL', carrierIds: [lone.id] })).status()).toBe(201);
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, w.label(w.pickup), w.label(w.drop));
    const none = page.getByTestId('no-truck-suggestion');
    await expect(none).toBeVisible();
    await expect(page.getByTestId('truck-suggestion')).toHaveCount(0);
    await expect(none.getByRole('button', { name: 'Change route' })).toBeVisible();
    await expect(none.getByRole('button', { name: /^Switch to/ })).toHaveCount(0);
    await expect(review(page)).toHaveCount(0);
    await none.getByRole('button', { name: 'Change route' }).click();
    await expect(field(page, 'Pickup')).toBeFocused();

    await pickPlace(page, 'Delivery', w.label(w.otherDrop));
    const sw = none.getByRole('button', { name: 'Switch to Broadcast (1 carrier)' });
    await expect(sw).toBeVisible();
    await expect(contract(page)).toBeChecked(); // never switched by itself
    await sw.click();
    await expect(broadcast(page)).toBeChecked();
    await expect(truckSuggestion(page, '32ft MXL')).toBeVisible();
    await expect(page.getByTestId('no-truck-suggestion')).toHaveCount(0);
  });
});

test.describe('Changing the method, route or truck late', () => {
  test('the typed details stay; a truck or tick that is no longer valid is cleared and the person is told', async ({ page, request }) => {
    const w = await world(request);
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, w.from, w.to);
    await pickTruck(page, '19ft');
    await fillDetails(page, '10');
    await tickContract(page, w.b.name);
    await tickContract(page, w.c.name);

    // Another method: the truck stays (Broadcast still suggests it), the details stay, nothing is said.
    await broadcast(page).check();
    await expect(picked(page, '19ft')).toBeChecked();
    await expect(field(page, 'Material name')).toHaveValue('Biscuits (packed cartons)');
    await expect(field(page, 'Total weight (declared)')).toHaveValue('10');
    await expect(page.getByTestId('truck-note')).toHaveCount(0);
    await contract(page).check();
    await expect(carrierRow(page, w.b.name).getByRole('checkbox')).toBeChecked(); // the ticks come back with the method
    await expect(carrierRow(page, w.c.name).getByRole('checkbox')).toBeChecked();

    // Another route where 19ft is not offered: the truck is cleared and the person is told; the details stay.
    await pickPlace(page, 'Delivery', w.toOther);
    await expect(page.getByTestId('truck-note')).toContainText('19ft is not available for contract on this route, so it was cleared. Choose a truck type.');
    await expectSuggested(page, await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.otherDrop.id));
    await expect(page.getByTestId('truck-suggestion').getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(field(page, 'Material name')).toHaveCount(0); // step 4 waits for a truck
    await pickTruck(page, '32ft MXL');
    await expect(field(page, 'Material name')).toHaveValue('Biscuits (packed cartons)');
    await expect(field(page, 'Total weight (declared)')).toHaveValue('10');
    // The ticks stay only for carriers still listed: Charlie has no rate there, Bravo has.
    await expect(carrierRows(page)).toHaveCount(1);
    await expect(page.getByTestId('carriers-note')).toContainText(`${w.c.name} was unticked: no contract rate for 32ft MXL on this route and date.`);
    await expect(carrierRow(page, w.b.name).getByRole('checkbox')).toBeChecked();
    await review(page).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByText(w.c.name)).toHaveCount(0);
  });

  test('carriers answered before the trucks: a tick that is still valid for the new route is not lost', async ({ page, request }) => {
    const w = await world(request);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route((u) => u.pathname.endsWith('/bookings/route-availability'), async (route) => {
      if (new URL(route.request().url()).searchParams.get('dropAddressId') === w.otherDrop.id) await held;
      await route.continue();
    });
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, w.from, w.to);
    await pickTruck(page, '19ft');
    await fillDetails(page, '10');
    await tickContract(page, w.b.name);
    // The new route has no 19ft: its carrier list (empty for 19ft) arrives first, the trucks later.
    const lane = page.waitForResponse((r) => r.url().includes('/bookings/lane-info') && r.url().includes(w.otherDrop.id));
    await pickPlace(page, 'Delivery', w.toOther);
    await (await lane).finished();
    release();
    await expect(page.getByTestId('truck-note')).toContainText('19ft is not available');
    await pickTruck(page, '32ft MXL');
    await expect(carrierRow(page, w.b.name).getByRole('checkbox')).toBeChecked();
    await expect(page.getByTestId('carriers-note')).toHaveCount(0);
  });

  test('a slow answer for the old route never shows, clears or ticks anything', async ({ page, request }) => {
    const w = await world(request);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    let asked = false;
    let served: Promise<unknown> | null = null;
    await page.route((u) => u.pathname.endsWith('/bookings/route-availability'), async (route) => {
      const u = new URL(route.request().url());
      if (u.searchParams.get('mode') === 'CONTRACT' && u.searchParams.get('dropAddressId') === w.drop.id) {
        asked = true;
        await held;
        served = route.continue();
        return;
      }
      await route.continue();
    });
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, w.from, w.to);
    await expect(page.getByTestId('availability-loading')).toBeVisible();
    await expect(page.getByTestId('truck-suggestion')).toHaveCount(0);
    await expect.poll(() => asked).toBe(true); // the page waits a moment before it asks
    // While it is pending the person changes the route: the trucks for the new route show and one is chosen.
    await pickPlace(page, 'Delivery', w.toOther);
    await expectSuggested(page, await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.otherDrop.id));
    await pickTruck(page, '32ft MXL');
    await fillDetails(page, '10');
    await tickContract(page, w.b.name);

    release();
    await expect.poll(() => served !== null).toBe(true);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(page.getByTestId('truck-suggestion')).toHaveCount(1);
    await expect(picked(page, '32ft MXL')).toBeChecked();
    await expect(page.getByTestId('truck-note')).toHaveCount(0);
    await expect(carrierRow(page, w.b.name).getByRole('checkbox')).toBeChecked();
    await expect(page.getByTestId('carriers-note')).toHaveCount(0);
  });
});

test.describe('The date and weight change the free trucks, and never block', () => {
  test('a pickup date with fewer free trucks shows a note, and the booking goes on to the review', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const vijay = await asUser(request, USERS.carrier);
    await awardedTrip(request, anita, r, { pune: true }); // Kaveri has accepted a load from Anita, so its free trucks show
    const number = `TN${10 + Math.floor(Math.random() * 89)}QX${1000 + Math.floor(Math.random() * 8999)}`;
    const made = await vijay.post('/carrier/trucks', { number, truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000, rcExpiry: dayIn(900), insuranceExpiry: dayIn(5), permitExpiry: dayIn(300), fitnessExpiry: dayIn(300), pucExpiry: dayIn(100) });
    expect(made.status(), await made.text()).toBe(201);
    const truck = (await made.json()).truck as { id: string };
    const extra: string[] = [];
    try {
      const date = dayIn(10);
      let tomorrow = (await apiSuggested(anita, 'CONTRACT', r.chakan, r.medchal, dayIn(1))).get('32ft SXL')!;
      const later = (await apiSuggested(anita, 'CONTRACT', r.chakan, r.medchal, date)).get('32ft SXL')!;
      // Other tests keep some Kaveri trucks busy tomorrow: add enough that run out of insurance before the later date.
      for (let k = tomorrow.free; k <= later.free; k++) {
        const more = await vijay.post('/carrier/trucks', { number: `TN${10 + Math.floor(Math.random() * 89)}QY${1000 + Math.floor(Math.random() * 8999)}`, truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000, rcExpiry: dayIn(900), insuranceExpiry: dayIn(5), permitExpiry: dayIn(300), fitnessExpiry: dayIn(300), pucExpiry: dayIn(100) });
        expect(more.status(), await more.text()).toBe(201);
        extra.push(((await more.json()).truck as { id: string }).id);
      }
      tomorrow = (await apiSuggested(anita, 'CONTRACT', r.chakan, r.medchal, dayIn(1))).get('32ft SXL')!;
      expect(tomorrow.free).toBeGreaterThan(later.free);

      await openBooking(page);
      await chooseMethod(page, 'Contract');
      await chooseRoute(page, 'Chakan Warehouse, Pune', 'Medchal DC, Hyderabad');
      // The page starts with tomorrow as the pickup date, so the trucks are for that day and say so.
      await expect(truckSuggestion(page, '32ft SXL')).toContainText(`${tomorrow.free} free on ${Number(dayIn(1).slice(8))} `);
      await pickTruck(page, '32ft SXL');
      await expect(page.getByTestId('fleet-note')).toHaveCount(0);
      await fillDetails(page, '8');
      await expect(page.getByTestId('fleet-note')).toHaveCount(0);
      await field(page, 'Pickup date').fill(date);
      const note = page.getByTestId('fleet-note');
      await expect(note).toContainText('32ft SXL availability changed after you entered the date or weight');
      await expect(note).toContainText('You can still book it.');
      await tickContract(page, 'Kaveri Roadlines');
      await review(page).click();
      await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    } finally {
      for (const id of [truck.id, ...extra]) await vijay.patch(`/carrier/trucks/${id}`, { isActive: false }); // put the fleet back
    }
  });
});

test.describe('Missing details, drafts and repeat', () => {
  test('Review lists what is missing, field by field, and the form keeps what was typed', async ({ page }) => {
    await openBooking(page);
    await chooseMethod(page, 'Broadcast');
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await pickTruck(page, '32ft MXL');
    await field(page, 'Total weight (declared)').fill('14');
    // With history on the route the time and unit are filled in; emptied, they are still required.
    await field(page, 'Reporting time').fill('');
    await page.getByLabel(/^Unit/).first().selectOption('');
    await review(page).click();
    for (const msg of ['Enter the reporting time.', 'Enter the material name.', 'Enter how many packages.', 'Choose the package unit.']) await expect(page.getByText(msg).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toHaveCount(0);
    await expect(field(page, 'Total weight (declared)')).toHaveValue('14');
    await expect(picked(page, '32ft MXL')).toBeChecked();
    // Fixing one clears only its message.
    await field(page, 'Material name').fill('Snacks');
    await expect(page.getByText('Enter the material name.')).toHaveCount(0);
    await expect(page.getByText('Enter the reporting time.').first()).toBeVisible();
  });

  test('a draft comes back after leaving the page: method, route, the chosen truck and what was typed', async ({ page }) => {
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await pickTruck(page, '32ft MXL');
    await fillDetails(page, '9.5');
    await tickContract(page, 'Kaveri Roadlines');
    await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: /^Shipments/ }).click();
    await page.getByRole('link', { name: '+ Book a shipment' }).click();
    await expect(contract(page)).toBeChecked();
    await expect(field(page, 'Pickup')).toHaveValue(/.+/);
    await expect(picked(page, '32ft MXL')).toBeChecked(); // still suggested, so kept
    await expect(field(page, 'Total weight (declared)')).toHaveValue('9.5');
    await expect(field(page, 'Material name')).toHaveValue('Biscuits (packed cartons)');
    await expect(carrierRow(page, 'Kaveri Roadlines').getByRole('checkbox')).toBeChecked();
    await expect(page.getByTestId('truck-note')).toHaveCount(0);
  });

  test('a repeated shipment fills the values but never picks the method; its truck stays only if suggested', async ({ page, request }) => {
    const anita = await shipperHead(request);
    await book(anita, await refs(anita));
    await loginUi(page, USERS.shipperHead, '/shipments/new?repeat=last');
    await expect(page.getByTestId('filled-note')).toHaveText('Filled in from your recent shipment. Choose how to book it to continue.');
    await expect(contract(page)).not.toBeChecked();
    await expect(broadcast(page)).not.toBeChecked();
    await expect(headings(page)).toHaveText(['How would you like to book your shipment?']);
    await chooseMethod(page, 'Broadcast');
    await expect(field(page, 'Pickup')).toHaveValue(/.+/);
    await expect(page.getByTestId('filled-note')).toHaveCount(0);
    await expect(picked(page, '32ft MXL')).toBeChecked();
  });

  test('a repeated truck the chosen method does not suggest is cleared, with a note', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    await book(anita, r);
    const master = (await (await anita.get('/vehicle-types')).json()) as { truckTypes: { name: string }[] };
    const offered = await apiSuggested(anita, 'BROADCAST', r.ambattur, r.hosur);
    const absent = master.truckTypes.map((x) => x.name).find((n) => !offered.has(n))!;
    await page.route((u) => u.pathname.endsWith('/bookings/recent'), async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      json.recent = json.recent.map((x: Record<string, unknown>, i: number) => (i === 0 ? { ...x, truckType: absent } : x));
      await route.fulfill({ response: res, json });
    });
    await loginUi(page, USERS.shipperHead, '/shipments/new?repeat=last');
    await expect(page.getByTestId('filled-note')).toBeVisible();
    await chooseMethod(page, 'Broadcast');
    await expect(page.getByTestId('truck-note')).toContainText(`${absent} is not available for broadcast on this route, so it was cleared. Choose a truck type.`);
    await expect(page.getByTestId('truck-suggestion').getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(field(page, 'Pickup')).toHaveValue(/.+/);
  });
});

void uniq;
