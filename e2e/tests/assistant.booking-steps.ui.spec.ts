import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, test, uniq } from './helpers';
import { giveFleet } from './fleet.helpers';
import { awardedTrip, book, refs } from './trips.helpers';
import {
  LANE_A,
  LANE_B,
  actionCard,
  apiSuggested,
  bookToCard,
  carrierRow,
  carrierRows,
  chooseMethod,
  chooseTruck,
  dayIn,
  field,
  fillDetails,
  fillRoute,
  form,
  lastReply,
  openBooking,
  ownRoute,
  pickPlace,
  replies,
  review,
  shot,
  stepEl,
  taps,
  tickCarrier,
  truckCard,
  truckCards,
  truckNames,
  tripsWithRef,
  world,
  type Suggested,
} from './assistant.booking-steps.helpers';

/**
 * The guided booking in the chat, in five steps: 1 Method (Contract or Broadcast, nothing else), 2 Route, 3 the suggested
 * trucks for that method and route, 4 Details with the date and (Contract) the carriers with a rate, 5 Review. The same
 * rule as the Book a shipment page (frontend/src/utils/booking-trucks.utils.ts); the page is in booking.truck-first.ui.spec.ts.
 * Seed lanes of Anita's company: Ambattur DC to Hosur Plant (32ft MXL, three contract carriers) and Chakan Warehouse to
 * Medchal DC (32ft SXL, two). Other tests make their own cities, carriers and contracts so counts never depend on other specs.
 */
const SHOTS = 'truck-first';
const err = (page: Page, key: string) => field(page, key).getByTestId('assistant-form-error');
const notice = (page: Page) => form(page).getByTestId('assistant-form-notice');
const answerRow = (page: Page, word: string) => form(page).getByTestId('assistant-form-answer').filter({ hasText: word });
const stepText = (n: number) => `Shipment booking: Step ${n} of 5`;
type Client = Awaited<ReturnType<typeof asUser>>;

async function at(page: Page, n: number, seen: number[]) {
  const line = n === 5 ? actionCard(page).getByTestId('assistant-action-step') : form(page).getByTestId('assistant-form-progress-text');
  await expect(line).toHaveText(stepText(n));
  seen.push(n);
}

type Detail = {
  trip: { id: string; number: string; reference: string | null; bodyType: string | null; truckType: string; weightTonnes: number; sourcingMode: string; status: string; pickup: { name: string }; drop: { name: string }; materials?: { name: string; packageQty: number; packageUnit: string }[] };
};
async function tripDetail(request: APIRequestContext, id: string) {
  const anita = await asUser(request, USERS.shipperHead);
  return (await (await anita.get(`/trips/${id}`)).json()) as Detail;
}

/** The trucks on screen are exactly the ones the route-availability API gives for this method and route, with the carriers counted. */
async function expectSuggested(page: Page, expected: Suggested) {
  const want = [...expected.keys()].sort();
  await expect.poll(async () => (await truckNames(page)).sort(), { timeout: 20_000 }).toEqual(want);
  for (const [name, e] of expected) await expect(truckCard(page, name)).toContainText(`${e.carriers} ${e.carriers === 1 ? 'carrier' : 'carriers'}`);
}

/** The carriers on screen in step 4 against GET /bookings/lane-info for the same route, truck and date. */
async function expectLane(page: Page, anita: Client, pickupId: string, dropId: string, truck: string, date: string, noneTicked = true) {
  const q = new URLSearchParams({ pickupAddressId: pickupId, dropAddressId: dropId, truckType: truck, pickupDate: date });
  const info = (await (await anita.get(`/bookings/lane-info?${q}`)).json()) as { contract: { carriers: { name: string; rate: number }[] } };
  const want = info.contract.carriers.map((c) => c.name).sort();
  await expect.poll(async () => (await carrierRows(page).evaluateAll((els) => els.map((e) => (e.querySelector('label span span') as HTMLElement | null)?.textContent?.trim() ?? ''))).sort(), { timeout: 20_000 }).toEqual(want);
  for (const c of info.contract.carriers) await expect(carrierRow(page, c.name).getByTestId('finalize-rate')).toHaveText(`₹${c.rate.toLocaleString('en-IN')}`);
  if (noneTicked) await expect(field(page, 'carriers').getByRole('checkbox', { checked: true })).toHaveCount(0);
  return info.contract.carriers;
}

test.describe('Five steps: Broadcast and Contract', () => {
  test('Broadcast: five cards in order, nothing booked before Confirm, the trip has what was chosen', async ({ page, request }) => {
    const ref = `BK5-${uniq()}`;
    const t = taps();
    await openBooking(page);
    const seen: number[] = [];
    await at(page, 1, seen);
    // Only the two methods are shown, nothing is chosen for the person, and no carrier, contract or route is on the card.
    await expect(field(page, 'sourcingMode').getByTestId('assistant-form-option')).toHaveText([/^Contract/, /^Broadcast/]);
    await expect(field(page, 'sourcingMode').getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(form(page).getByTestId('assistant-form-answer')).toHaveCount(0);
    await shot(page, `${SHOTS}/01-method`, true);
    await chooseMethod(page, 'Broadcast', t);
    await at(page, 2, seen);
    await expect(field(page, 'pickup')).toBeVisible();
    await expect(field(page, 'truckType')).toHaveCount(0);
    await shot(page, `${SHOTS}/02-route`, true);
    await fillRoute(page, LANE_A.pickup, LANE_A.drop, t);
    await at(page, 3, seen);
    await expect(field(page, 'material')).toHaveCount(0); // no detail before the truck
    await expect(form(page).getByText('Free trucks are for today. They are checked again for your pickup date.')).toBeVisible();
    // The body type is optional and sits with the trucks.
    await field(page, 'bodyType').getByRole('combobox').selectOption('Closed Body');
    await shot(page, `${SHOTS}/04-trucks-broadcast`, true);
    await chooseTruck(page, LANE_A.truck, t);
    await at(page, 4, seen);

    await fillDetails(page, { material: 'Wheat atta', qty: '200', unit: 'Bags', weight: LANE_A.weight }, t);
    await form(page).getByTestId('assistant-form-optional').locator('summary').click();
    await field(page, 'reference').getByRole('textbox').fill(ref);
    await field(page, 'deliveryOrderNo').getByRole('textbox').fill('DO-7781');
    await field(page, 'receiverContact').getByRole('textbox').fill('Ramesh Naidu, 98450 12345');
    await field(page, 'notes').getByRole('textbox').fill('Unload before 6 pm at gate 2');
    await expect(form(page).getByTestId('assistant-form-broadcast-count')).toContainText('carriers will be asked to quote');
    await expect(field(page, 'quoteWindow').getByRole('combobox').locator('option').first()).toContainText('Company default (');
    await shot(page, `${SHOTS}/06-details-broadcast`, true);
    await review(page, t);

    await at(page, 5, seen);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
    const card = actionCard(page);
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    for (const text of [LANE_A.pickup, LANE_A.drop, 'Wheat atta', '16 t', 'Closed Body', ref, 'Broadcast']) await expect(card).toContainText(text);
    await expect(lastReply(page)).toContainText('Nothing is booked until then');
    await shot(page, `${SHOTS}/07-review`);

    // Nothing exists before Confirm.
    expect((await tripsWithRef(request, ref)).total).toBe(0);
    await card.getByRole('button', { name: 'Confirm booking' }).click();
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    const result = card.getByTestId('assistant-action-result');
    await expect(result).toContainText(/Booked SH-\d+/);
    await shot(page, `${SHOTS}/08-confirmed`);
    const number = ((await result.textContent()) ?? '').match(/SH-\d+/)![0];

    const found = await tripsWithRef(request, ref);
    expect(found.total).toBe(1);
    expect(found.trips[0].number).toBe(number);
    const { trip } = await tripDetail(request, found.trips[0].id);
    expect(trip).toMatchObject({ reference: ref, bodyType: 'Closed Body', truckType: '32ft MXL', weightTonnes: 16, sourcingMode: 'BROADCAST' });
    expect(trip.pickup.name).toBe('Ambattur DC');
    expect(trip.drop.name).toBe('Hosur Plant');
    if (trip.materials) expect(trip.materials[0]).toMatchObject({ name: 'Wheat atta', packageQty: 200, packageUnit: 'Bags' });
    await card.getByTestId('assistant-action-result-link').first().click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${found.trips[0].id}$`));
    await expect(page.getByText(number).first()).toBeVisible();
  });

  test('Contract: clicking it shows no carrier or contract, only the route; the carriers come with the date and only the ticked are offered the load', async ({ page, request }) => {
    const t = taps();
    const asked: string[] = [];
    page.on('request', (rq) => {
      const u = new URL(rq.url());
      if (/\/(bookings\/contracts|assistant\/guide\/(contracts|booking-carriers|route-availability))$/.test(u.pathname)) asked.push(u.pathname);
    });
    await openBooking(page);
    const seen: number[] = [];
    await at(page, 1, seen);
    await chooseMethod(page, 'Contract', t);
    await at(page, 2, seen);
    // 2a: no carrier, contract, checkbox or search after the method; nothing was asked of the server either.
    await expect(form(page).getByRole('checkbox')).toHaveCount(0);
    await expect(form(page).getByRole('group', { name: 'Your contracts' })).toHaveCount(0);
    await expect(form(page).getByTestId('finalize-carrier')).toHaveCount(0);
    await expect(form(page).getByTestId('contract-row')).toHaveCount(0);
    await expect(form(page).getByLabel('Search contracts')).toHaveCount(0);
    await expect(field(page, 'pickup')).toBeVisible();
    expect(asked).toEqual([]);

    await fillRoute(page, LANE_A.pickup, LANE_A.drop, t);
    await at(page, 3, seen);
    await expect(truckCard(page, LANE_A.truck)).toContainText('from ₹43,800'); // the lowest contract rate for this truck on this route
    await shot(page, `${SHOTS}/03-trucks-contract`, true);
    await chooseTruck(page, LANE_A.truck, t);
    await at(page, 4, seen);
    await fillDetails(page, { material: 'Wheat atta', qty: '120', unit: 'Cartons', weight: LANE_A.weight }, t);

    // 2c: the carriers with a rate for this route, truck and date, none ticked for the person.
    const rows = carrierRows(page);
    await expect(rows).toHaveCount(LANE_A.carriers);
    await expect(field(page, 'carriers').getByRole('checkbox', { checked: true })).toHaveCount(0);
    await expect(carrierRow(page, 'Deccan Freight Carriers')).toContainText('₹43,800');
    await expect(carrierRow(page, 'Kaveri Roadlines')).toContainText('₹44,500');
    await expect(carrierRow(page, 'NorthStar')).toContainText('₹45,200');
    expect(await field(page, 'carriers').getByTestId('finalize-recommended').count()).toBeLessThanOrEqual(1); // marked at most once, never ticked

    // Review with none ticked says so and stays on the card; nothing was created.
    await form(page).getByTestId('assistant-form-submit').click();
    await expect(err(page, 'carriers')).toHaveText('Tick at least one carrier.');
    await expect(actionCard(page)).toHaveCount(0);
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');

    await tickCarrier(page, 'Deccan Freight Carriers', t);
    await tickCarrier(page, 'Kaveri Roadlines', t);
    await expect(err(page, 'carriers')).toHaveCount(0);
    await shot(page, `${SHOTS}/05-details-contract`, true);
    // A budget only flags carriers over it.
    await field(page, 'budget').getByRole('spinbutton').fill('44000');
    await expect(carrierRow(page, 'Kaveri Roadlines')).toContainText('Over budget');
    await expect(carrierRow(page, 'Deccan Freight Carriers')).not.toContainText('Over budget');
    await expect(rows).toHaveCount(LANE_A.carriers);
    await field(page, 'budget').getByRole('spinbutton').fill('');
    await review(page, t);
    await at(page, 5, seen);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
    const card = actionCard(page);
    const line = card.locator('[data-testid="assistant-action-line"]').filter({ hasText: 'Carrier search' });
    await expect(line).toContainText('Deccan Freight Carriers');
    await expect(line).toContainText('Kaveri Roadlines');
    await expect(line).not.toContainText('NorthStar');
    await card.getByRole('button', { name: 'Confirm booking' }).click();
    t.n += 1;
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    const number = (((await card.getByTestId('assistant-action-result').textContent()) ?? '').match(/SH-\d+/) ?? [''])[0];
    expect(number).toMatch(/^SH-\d+$/);
    console.log(`TAPS contract with two carriers: ${t.n}`);
    expect(t.n).toBe(14);

    const anita = await asUser(request, USERS.shipperHead);
    const list = (await (await anita.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string }[] };
    expect(list.trips).toHaveLength(1);
    const { trip } = await tripDetail(request, list.trips[0].id);
    expect(trip).toMatchObject({ truckType: '32ft MXL', weightTonnes: 16, sourcingMode: 'CONTRACT' });
    // NorthStar was not ticked: its portal user does not see the load.
    const northstar = await asUser(request, USERS.otherCarrier);
    const seenByNorthstar = (await (await northstar.get(`/trips?days=0&q=${number}`)).json()) as { trips?: unknown[]; total?: number };
    expect(seenByNorthstar.total ?? seenByNorthstar.trips?.length ?? 0).toBe(0);
  });

  test('no optional field is needed: Broadcast books with only the required answers', async ({ page, request }) => {
    const t = taps();
    await openBooking(page);
    await bookToCard(page, { lane: LANE_B, mode: 'Broadcast', t, cargo: { material: 'Spices (packed)', qty: '40', unit: 'Cartons' } });
    const card = actionCard(page);
    await expect(card).not.toContainText('Body type');
    await card.getByRole('button', { name: 'Confirm booking' }).click();
    t.n += 1;
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    console.log(`TAPS broadcast: ${t.n}`);
    expect(t.n).toBe(12);
    const number = (((await card.getByTestId('assistant-action-result').textContent()) ?? '').match(/SH-\d+/) ?? [''])[0];
    const anita = await asUser(request, USERS.shipperHead);
    const list = (await (await anita.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string }[] };
    expect(list.trips).toHaveLength(1);
    const { trip } = await tripDetail(request, list.trips[0].id);
    expect(trip).toMatchObject({ truckType: '32ft SXL', weightTonnes: 8, sourcingMode: 'BROADCAST', status: 'QUOTES_REQUESTED' });
    expect(trip.bodyType ?? null).toBeNull();
    expect(trip.reference ?? null).toBeNull();
  });
});

test.describe('The suggested trucks are what the route offers', () => {
  test('they equal GET route-availability for the method and route; they differ by method and by route; a truck not on the route is not offered', async ({ page, request }) => {
    const w = await world(request);
    const contractD = await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.drop.id);
    const broadcastD = await apiSuggested(w.anita, 'BROADCAST', w.pickup.id, w.drop.id);
    const contractO = await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.otherDrop.id);
    const broadcastO = await apiSuggested(w.anita, 'BROADCAST', w.pickup.id, w.otherDrop.id);
    // The data allows the differences the test claims.
    expect([...contractD.keys()].sort()).toEqual(['19ft', '32ft MXL']);
    expect([...broadcastD.keys()].sort()).toEqual(['19ft', '32ft MXL', '32ft SXL']);
    expect([...contractO.keys()]).toEqual(['32ft MXL']);
    expect([...broadcastO.keys()]).toEqual(['32ft MXL']);

    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await fillRoute(page, w.from, w.to);
    await expectSuggested(page, contractD);
    await expect(truckCard(page, '32ft SXL')).toHaveCount(0); // a lane carrier is not on contract
    await expect(truckCard(page, '19ft')).toContainText('from ₹25,000'); // the lowest contract rate for the type, the rate of Charlie
    await expect(truckCard(page, '32ft MXL')).toContainText('from ₹30,000');

    // Another route, the same method.
    await answerRow(page, 'Route').click();
    await pickPlace(page, 'drop', w.toOther);
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expectSuggested(page, contractO);
    await expect(truckCard(page, '19ft')).toHaveCount(0);

    // Another method on the first route: Broadcast also asks the lane carriers.
    await answerRow(page, 'Route').click();
    await pickPlace(page, 'drop', w.to);
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expectSuggested(page, contractD);
    await answerRow(page, 'Method').click();
    await field(page, 'sourcingMode').getByRole('button', { name: /^Broadcast/ }).click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expectSuggested(page, broadcastD);
    await expect(truckCard(page, '32ft SXL')).not.toContainText('from ₹'); // no contract rate for a broadcast-only carrier
    // Every card names the free trucks of the day looked at; with none free it still can be chosen.
    for (const n of await truckNames(page)) await expect(truckCard(page, n).getByTestId('suggested-free')).toHaveText(/free today|None free today|Carrier confirms the truck/);
  });

  test('truck and body options come from the master, and a truck outside the route is never listed', async ({ page, request }) => {
    const demo = await asUser(request, USERS.demoHead);
    const master = (await (await demo.get('/vehicle-types')).json()) as { truckTypes: { name: string; capacity: string | null }[]; bodyTypes: { name: string }[] };
    await openBooking(page, USERS.demoHead);
    await chooseMethod(page, 'Contract');
    await fillRoute(page, 'Sriperumbudur Plant, Chennai', 'Whitefield DC, Bengaluru');
    const shown = await truckNames(page);
    expect(shown.length).toBeGreaterThan(0);
    const names = master.truckTypes.map((x) => x.name);
    for (const n of shown) expect(names).toContain(n); // only master types
    expect(shown.length).toBeLessThan(names.length); // and only those on this route
    for (const old of ['14ft', '17ft', '20ft SXL', '22ft', '24ft']) expect(shown).not.toContain(old);
    for (const n of shown) {
      const cap = master.truckTypes.find((x) => x.name === n)!.capacity;
      if (cap) await expect(truckCard(page, n)).toContainText(cap);
    }
    const options = await field(page, 'bodyType').getByRole('combobox').locator('option').allTextContents();
    expect(options[0]).toBe('Any body type');
    expect(options.slice(1)).toEqual(master.bodyTypes.map((b) => b.name));
  });
});

test.describe('Contract carriers follow the route, truck and date', () => {
  test('only carriers with a rate for them are listed, equal to lane-info; none is ticked; the date can add a carrier', async ({ page, request }) => {
    const w = await world(request);
    const later = await w.carrier('Latestart');
    giveFleet([later.id]); // booking asks only carriers with a free truck and driver
    await w.card(later.id, [w.line(21000)], { validFrom: dayIn(5) }); // a contract that starts in five days
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await fillRoute(page, w.from, w.to);
    await chooseTruck(page, '32ft MXL');
    await fillDetails(page, { weight: '10', day: 'Tomorrow' });
    const first = await expectLane(page, w.anita, w.pickup.id, w.drop.id, '32ft MXL', dayIn(1));
    expect(first.map((c) => c.name).sort()).toEqual([w.a.name, w.b.name].sort()); // Charlie has no 32ft MXL rate; Latestart has not started
    await expect(carrierRows(page).filter({ hasText: w.c.name })).toHaveCount(0);
    await expect(carrierRows(page).filter({ hasText: later.name })).toHaveCount(0);

    // A later date, when Latestart's contract has started: it is listed (the earlier choice stays).
    await tickCarrier(page, w.a.name);
    await fillDetails(page, { material: '', qty: '', unit: '', weight: '', time: '', date: dayIn(10) });
    const second = await expectLane(page, w.anita, w.pickup.id, w.drop.id, '32ft MXL', dayIn(10), false);
    expect(second.map((c) => c.name)).toContain(later.name);
    await expect(carrierRow(page, later.name)).toBeVisible();
    await expect(carrierRow(page, w.a.name).getByRole('checkbox')).toBeChecked();
    await expect(carrierRow(page, later.name).getByRole('checkbox')).not.toBeChecked(); // never ticked for the person
  });

  test('Review offers the load only to the ticked carriers (the card names exactly them)', async ({ page, request }) => {
    const w = await world(request);
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await fillRoute(page, w.from, w.to);
    await chooseTruck(page, '19ft');
    await fillDetails(page, { weight: '5' });
    await expect(carrierRows(page)).toHaveCount(2); // Bravo and Charlie
    await tickCarrier(page, w.c.name);
    await review(page);
    const line = actionCard(page).locator('[data-testid="assistant-action-line"]').filter({ hasText: 'Carrier search' });
    await expect(line).toContainText(w.c.name);
    await expect(line).not.toContainText(w.b.name);
    await expect(line).not.toContainText(w.a.name);
  });
});

test.describe('No truck for the route', () => {
  test('a message with Change route and, only when it reaches someone, a Switch to the other method', async ({ page, request }) => {
    const w = await ownRoute(request);
    // A lane carrier on o to `other` only: there Contract has no truck but Broadcast would reach one carrier.
    const lone = await w.carrier('Laneonly');
    expect((await w.anita.post('/lanes', { origin: w.o, destination: w.other, truckType: '32ft MXL', carrierIds: [lone.id] })).status()).toBe(201);
    // Nobody on o to d at all.
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await fillRoute(page, w.label(w.pickup), w.label(w.drop));
    const none = form(page).getByTestId('assistant-form-no-truck');
    await expect(none).toBeVisible();
    await expect(truckCards(page)).toHaveCount(0);
    await expect(form(page).getByTestId('assistant-form-change-route')).toBeVisible();
    await expect(form(page).getByTestId('assistant-form-switch-method')).toHaveCount(0); // the other method reaches nobody either
    await shot(page, `${SHOTS}/09-no-truck`, true);
    await form(page).getByTestId('assistant-form-change-route').click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'route');

    await pickPlace(page, 'drop', w.label(w.otherDrop));
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    const sw = form(page).getByTestId('assistant-form-switch-method');
    await expect(sw).toHaveText('Switch to Broadcast (1 carrier)');
    await expect(answerRow(page, 'Method')).toContainText('Contract'); // never switched by itself
    await sw.click();
    await expect(answerRow(page, 'Method')).toContainText('Broadcast');
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(truckCard(page, '32ft MXL')).toBeVisible();
    await expect(form(page).getByTestId('assistant-form-no-truck')).toHaveCount(0);
  });
});

test.describe('Changing the method, route, truck or date late', () => {
  test('the typed details stay; a truck or tick that is no longer valid is cleared and the person is told', async ({ page, request }) => {
    const w = await world(request);
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await fillRoute(page, w.from, w.to);
    await chooseTruck(page, '19ft');
    await fillDetails(page, { material: 'Wheat atta', qty: '12', unit: 'Bags', weight: '10' });
    await tickCarrier(page, w.b.name);
    await tickCarrier(page, w.c.name);

    // Another method: the details stay, and the truck stays because Broadcast still suggests it.
    await answerRow(page, 'Method').click();
    await field(page, 'sourcingMode').getByRole('button', { name: /^Broadcast/ }).click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(truckCard(page, '19ft')).toHaveAttribute('aria-pressed', 'true');
    await expect(answerRow(page, 'Details')).toContainText('Wheat atta');
    await expect(notice(page)).toHaveCount(0);
    // Back to Contract: the ticks were kept with the form.
    await answerRow(page, 'Method').click();
    await field(page, 'sourcingMode').getByRole('button', { name: /^Contract/ }).click();
    await expect(truckCard(page, '19ft')).toHaveAttribute('aria-pressed', 'true');
    await form(page).getByTestId('assistant-form-next').click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
    await expect(carrierRow(page, w.b.name).getByRole('checkbox')).toBeChecked();
    await expect(carrierRow(page, w.c.name).getByRole('checkbox')).toBeChecked();

    // Another route where 19ft is not offered: the truck is cleared and the person is told; the details stay.
    await answerRow(page, 'Route').click();
    await pickPlace(page, 'drop', w.toOther);
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(notice(page)).toContainText('19ft is not offered for Contract on this route, so choose the truck again.');
    await expectSuggested(page, await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.otherDrop.id));
    await expect(truckCards(page).and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
    await chooseTruck(page, '32ft MXL');
    // The ticks stay only for carriers still listed: Charlie has no rate there, Bravo has.
    await expect(carrierRows(page)).toHaveCount(1);
    await expect(notice(page)).toContainText(`${w.c.name} has no rate for this route, truck and date, so it was unticked.`);
    await expect(carrierRow(page, w.b.name).getByRole('checkbox')).toBeChecked();
    // Nothing typed was lost.
    await expect(field(page, 'material').locator('input')).toHaveValue('Wheat atta');
    await expect(field(page, 'packageQty').getByRole('spinbutton')).toHaveValue('12');
    await expect(field(page, 'packageUnit').getByRole('combobox')).toHaveValue('Bags');
    await expect(field(page, 'weight').getByRole('spinbutton')).toHaveValue('10');
    await expect(field(page, 'pickupDate').getByRole('button', { name: 'Tomorrow' })).toHaveAttribute('aria-pressed', 'true');
    await review(page);
    const line = actionCard(page).locator('[data-testid="assistant-action-line"]').filter({ hasText: 'Carrier search' });
    await expect(line).toContainText(w.b.name);
    await expect(line).not.toContainText(w.c.name);
  });

  test('a slow answer for the old route never shows, clears or sends anything', async ({ page, request }) => {
    const w = await world(request);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    let served: Promise<unknown> | null = null;
    // The Contract answer for the first route (o to d) is held back; every other answer goes through.
    await page.route('**/api/assistant/guide/route-availability?*', async (route) => {
      const u = new URL(route.request().url());
      if (u.searchParams.get('mode') === 'CONTRACT' && u.searchParams.get('drop') === w.to) {
        await held;
        served = route.continue();
        return;
      }
      await route.continue();
    });
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await fillRoute(page, w.from, w.to);
    await expect(form(page).getByTestId('assistant-form-loading')).toBeVisible();
    await expect(truckCards(page)).toHaveCount(0);

    // While it is pending the person changes the route: the trucks for the new route show.
    await answerRow(page, 'Route').click();
    await pickPlace(page, 'drop', w.toOther);
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expectSuggested(page, await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.otherDrop.id));
    await chooseTruck(page, '32ft MXL');

    // The old answer arrives now: nothing on screen changes and nothing is cleared.
    release();
    await expect.poll(() => served !== null).toBe(true);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
    await expect(notice(page)).toHaveCount(0);
    await answerRow(page, 'Truck').click();
    await expect(truckCard(page, '32ft MXL')).toHaveAttribute('aria-pressed', 'true');
    await expect(truckCard(page, '19ft')).toHaveCount(0);
    await expect(notice(page)).toHaveCount(0);
  });

  test('a method change whose answer is slow keeps the chosen truck until the answer is in', async ({ page, request }) => {
    const w = await world(request);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await fillRoute(page, w.from, w.to);
    await chooseTruck(page, '19ft');
    await fillDetails(page, { weight: '5' });
    await page.route('**/api/assistant/guide/route-availability?*', async (route) => {
      if (new URL(route.request().url()).searchParams.get('mode') === 'BROADCAST') await held;
      await route.continue();
    });
    await answerRow(page, 'Method').click();
    await field(page, 'sourcingMode').getByRole('button', { name: /^Broadcast/ }).click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(form(page).getByTestId('assistant-form-loading')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    release();
    await expectSuggested(page, await apiSuggested(w.anita, 'BROADCAST', w.pickup.id, w.drop.id));
    await expect(truckCard(page, '19ft')).toHaveAttribute('aria-pressed', 'true');
    await expect(notice(page)).toHaveCount(0);
  });
});

test.describe('The date changes the free trucks, and never blocks', () => {
  test('a pickup date on which fewer trucks are free shows a note, and the booking goes on to the review', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const vijay = await asUser(request, USERS.carrier);
    await awardedTrip(request, anita, r, { pune: true }); // Kaveri has accepted a load from Anita, so its free trucks show
    const expiry = (n: number) => dayIn(n);
    const number = () => `TN${10 + Math.floor(Math.random() * 89)}QX${1000 + Math.floor(Math.random() * 8999)}`;
    // A new Kaveri truck with insurance valid for five days: free today, not on a date after that.
    const made = await vijay.post('/carrier/trucks', { number: number(), truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000, rcExpiry: expiry(900), insuranceExpiry: expiry(5), permitExpiry: expiry(300), fitnessExpiry: expiry(300), pucExpiry: expiry(100) });
    expect(made.status(), await made.text()).toBe(201);
    const truck = (await made.json()).truck as { id: string };
    try {
      const date = dayIn(10);
      const today = (await apiSuggested(anita, 'CONTRACT', r.chakan, r.medchal)).get('32ft SXL')!;
      const later = (await apiSuggested(anita, 'CONTRACT', r.chakan, r.medchal, date)).get('32ft SXL')!;
      expect(today.free).toBeGreaterThan(later.free); // the data allows the change

      await openBooking(page);
      await chooseMethod(page, 'Contract');
      await fillRoute(page, LANE_B.pickup, LANE_B.drop);
      // Step 3 is for today and says so.
      await expect(form(page).getByText('Free trucks are for today. They are checked again for your pickup date.')).toBeVisible();
      await expect(truckCard(page, LANE_B.truck).getByTestId('suggested-free')).toHaveText(`${today.free} free today`);
      await chooseTruck(page, LANE_B.truck);
      await expect(form(page).getByTestId('assistant-form-fleet-changed')).toHaveCount(0); // no date yet

      await fillDetails(page, { weight: LANE_B.weight, date });
      const changed = form(page).getByTestId('assistant-form-fleet-changed');
      await expect(changed).toContainText('Free trucks changed for 32ft SXL');
      await expect(changed).toContainText(`"${today.free} free today"`);
      await expect(changed).toContainText('You can still go on.');
      // It informs only: the carriers are listed, one is ticked, and Review goes through.
      await tickCarrier(page, 'Kaveri Roadlines');
      await review(page);
      await expect(actionCard(page)).toHaveAttribute('data-status', 'PENDING');
      await expect(actionCard(page)).toContainText('Kaveri Roadlines');
    } finally {
      await vijay.patch(`/carrier/trucks/${truck.id}`, { isActive: false }); // put the fleet back
    }
  });
});

test.describe('Continue with missing or wrong answers', () => {
  test('step 1: Continue with no method names it and focuses the first option', async ({ page }) => {
    await openBooking(page);
    await form(page).getByTestId('assistant-form-next').click();
    await expect(err(page, 'sourcingMode')).toHaveText('Choose how you would like to book.');
    await expect(field(page, 'sourcingMode').getByTestId('assistant-form-option').first()).toBeFocused();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'method');
    await chooseMethod(page, 'Contract');
    await expect(form(page).getByTestId('assistant-form-answer').filter({ hasText: 'Method' })).toContainText('Contract');
  });

  test('step 2: each missing address is named, focus goes to the first, and the same address twice is refused at once', async ({ page }) => {
    await openBooking(page);
    await chooseMethod(page, 'Broadcast');
    await expect(field(page, 'pickup').getByRole('group', { name: /Recent pickup addresses/ })).toBeVisible();
    await form(page).getByTestId('assistant-form-next').click();
    await expect(err(page, 'pickup')).toHaveText('Choose the pickup address.');
    await expect(err(page, 'drop')).toHaveText('Choose the drop address.');
    await expect(field(page, 'pickup').locator('input').first()).toBeFocused();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'route');
    await pickPlace(page, 'pickup', 'Hosur Plant, Bengaluru');
    await expect(err(page, 'pickup')).toHaveCount(0);
    await expect(err(page, 'drop')).toHaveText('Choose the drop address.');
    await pickPlace(page, 'drop', 'Hosur Plant, Bengaluru');
    await expect(err(page, 'drop')).toHaveText('Drop must differ from pickup.');
    await expect(stepEl(page)).toHaveAttribute('data-step', 'route');
    await pickPlace(page, 'drop', 'Medchal DC, Hyderabad');
    await expect(err(page, 'drop')).toHaveCount(0);
    // A route is complete: the trucks step opens by itself (here: nobody runs it).
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(form(page).getByTestId('assistant-form-no-truck')).toBeVisible();
    await expect(answerRow(page, 'Route')).toContainText('Hosur Plant, Bengaluru → Medchal DC, Hyderabad');
  });

  test('step 3: Continue with no truck names it and focuses the first card; a tap fixes it', async ({ page }) => {
    await openBooking(page);
    await chooseMethod(page, 'Broadcast');
    await fillRoute(page, LANE_B.pickup, LANE_B.drop);
    await form(page).getByTestId('assistant-form-next').click();
    await expect(err(page, 'truckType')).toHaveText('Choose a truck.');
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(truckCards(page).first()).toBeFocused();
    await chooseTruck(page, LANE_B.truck);
    await expect(err(page, 'truckType')).toHaveCount(0);
  });

  test('step 4: every missing field is named, packages must be whole, weight 0 to 60 t, all correctable; Contract needs a tick', async ({ page }) => {
    await openBooking(page);
    await chooseMethod(page, 'Contract');
    await fillRoute(page, LANE_B.pickup, LANE_B.drop);
    await chooseTruck(page, LANE_B.truck);
    const submit = form(page).getByTestId('assistant-form-submit');
    await submit.click();
    await expect(err(page, 'material')).toHaveText('Enter or choose the material.');
    await expect(err(page, 'packageQty')).toHaveText('Enter the number of packages.');
    await expect(err(page, 'packageUnit')).toHaveText('Choose the package unit.');
    await expect(err(page, 'weight')).toHaveText('Enter the weight.');
    await expect(err(page, 'pickupDate')).toHaveText('Choose the pickup date.');
    await expect(err(page, 'reportingAt')).toHaveText('Choose the reporting time.');
    await expect(err(page, 'weightUnit')).toHaveCount(0); // the unit starts on tonnes
    await expect(field(page, 'material').locator('input').first()).toBeFocused();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
    await shot(page, '47-booking-missing-fields');

    // Each message goes when its field is fixed.
    await fillDetails(page, { material: 'Wheat atta', qty: '', unit: 'Bags', weight: '', day: 'Tomorrow', time: '09:00' });
    await expect(err(page, 'material')).toHaveCount(0);
    await expect(err(page, 'packageUnit')).toHaveCount(0);
    await expect(err(page, 'pickupDate')).toHaveCount(0);
    await expect(err(page, 'reportingAt')).toHaveCount(0);

    const qty = field(page, 'packageQty').getByRole('spinbutton');
    for (const bad of ['2.5', '0']) {
      await qty.fill(bad);
      await submit.click();
      await expect(err(page, 'packageQty')).toHaveText('Packages must be a whole number.');
      await expect(qty).toBeFocused();
    }
    await qty.fill('40');
    await expect(err(page, 'packageQty')).toHaveCount(0);
    const weight = field(page, 'weight').getByRole('spinbutton');
    await weight.fill('0');
    await submit.click();
    await expect(err(page, 'weight')).toHaveText('Weight must be more than zero.');
    await expect(weight).toBeFocused();
    await weight.fill('60.5');
    await submit.click();
    await expect(err(page, 'weight')).toHaveText('Weight must be more than 0 and at most 60 tonnes.');
    await field(page, 'weightUnit').getByRole('combobox').selectOption('kg');
    await weight.fill('60500');
    await submit.click();
    await expect(err(page, 'weight')).toHaveText('Weight must be more than 0 and at most 60,000 kg.');
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
    // Exactly 60 tonnes is allowed; Contract still needs a carrier.
    await weight.fill('60000');
    await submit.click();
    await expect(err(page, 'carriers')).toHaveText('Tick at least one carrier.');
    await field(page, 'budget').getByRole('spinbutton').fill('-5');
    await submit.click();
    await expect(err(page, 'budget')).toHaveText('Budget must be more than zero.');
    await field(page, 'budget').getByRole('spinbutton').fill('');
    await tickCarrier(page, 'Kaveri Roadlines');
    await review(page);
    await expect(actionCard(page)).toContainText('Kaveri Roadlines');
  });
});

test.describe('Going back and editing', () => {
  test('Back keeps every answer; Edit details keeps method and ticks; a new drop clears only the truck that is not offered there', async ({ page }) => {
    await openBooking(page, USERS.demoHead);
    const chennai = 'Sriperumbudur Plant, Chennai';
    await chooseMethod(page, 'Contract');
    await fillRoute(page, chennai, 'Kompally DC, Hyderabad');
    await chooseTruck(page, '32ft SXL');
    await fillDetails(page, { material: 'Wheat atta', qty: '150', unit: 'Bags', weight: '8' });
    await expect(carrierRows(page)).toHaveCount(3);
    await tickCarrier(page, 'Thirumala Roadways');
    await expect(carrierRow(page, 'Thirumala Roadways')).toContainText('₹51,000');

    // Back goes to the step before, with its answers kept.
    await form(page).getByTestId('assistant-form-back').click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(truckCard(page, '32ft SXL')).toHaveAttribute('aria-pressed', 'true');
    await expect(answerRow(page, 'Route')).toContainText('Kompally DC');
    await form(page).getByTestId('assistant-form-next').click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
    await expect(field(page, 'weight').getByRole('spinbutton')).toHaveValue('8');
    await expect(field(page, 'material').locator('input')).toHaveValue('Wheat atta');
    await expect(carrierRow(page, 'Thirumala Roadways').getByRole('checkbox')).toBeChecked();
    await tickCarrier(page, 'Shivam Transport Co');
    await review(page);
    const first = actionCard(page);
    await expect(first).toHaveAttribute('data-status', 'PENDING');

    // Edit details: the form comes back with every answer, the method and both ticks included.
    await first.getByTestId('assistant-action-edit').click();
    await expect(lastReply(page)).toContainText('Your answers are kept');
    await expect(form(page).getByTestId('assistant-form-answer')).toHaveCount(4);
    await expect(answerRow(page, 'Method')).toContainText('Contract');
    await expect(answerRow(page, 'Truck')).toContainText('32ft SXL');
    await expect(answerRow(page, 'Details')).toContainText('Wheat atta');
    await expect(answerRow(page, 'Details')).toContainText('Thirumala Roadways');
    await expect(answerRow(page, 'Details')).toContainText('Shivam Transport Co');

    // Change the drop to a place where 32ft SXL is not offered for Contract: the truck is cleared and the person is told.
    await answerRow(page, 'Route').click();
    await pickPlace(page, 'drop', 'Whitefield DC, Bengaluru');
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(notice(page)).toContainText('32ft SXL is not offered for Contract on this route, so choose the truck again.');
    await expect(truckCard(page, '32ft SXL')).toHaveCount(0);
    await chooseTruck(page, '32ft MXL');
    await expect(carrierRows(page)).toHaveCount(4);
    await expect(carrierRow(page, 'Thirumala Roadways')).toContainText('₹44,100');
    await expect(carrierRow(page, 'Thirumala Roadways').getByRole('checkbox')).toBeChecked();
    await expect(carrierRow(page, 'Shivam Transport Co').getByRole('checkbox')).toBeChecked();
    await expect(carrierRow(page, 'Nilgiri').getByRole('checkbox')).not.toBeChecked();
    await expect(field(page, 'material').locator('input')).toHaveValue('Wheat atta');

    const sent = page.waitForRequest((rq) => rq.url().endsWith('/assistant/guide/booking') && rq.method() === 'POST');
    await review(page);
    const body = (await (await sent).postDataJSON()) as { values: Record<string, string> };
    expect(body.values).toMatchObject({ pickup: chennai, drop: 'Whitefield DC, Bengaluru', truckType: '32ft MXL', material: 'Wheat atta', packageQty: '150', weight: '8' });
    expect(body.values.carriers).toContain('Thirumala Roadways — ₹44,100');
    expect(body.values.carriers).toContain('Shivam Transport Co — ₹');
    expect(body.values.carriers).not.toContain('Nilgiri');
    expect(Object.keys(body.values)).not.toContain('contracts'); // the ticks stay in the chat; the server gets the derived carriers
    await expect(actionCard(page).locator('[data-testid="assistant-action-line"]').filter({ hasText: 'Carrier search' })).not.toContainText('Nilgiri');
  });
});

test.describe('When Confirm or the summary fails', () => {
  // The failures are made on purpose; the browser logs them as console errors.
  test.use({ allowedConsole: /status of 500|net::ERR|Failed to load resource/ });
  const CONFIRM = '**/api/assistant/actions/*/confirm';

  test('Confirm fails with a 500: a clear message, nothing booked, and Try again books exactly once', async ({ page, request }) => {
    const ref = `BK5F-${uniq()}`;
    let calls = 0;
    await page.route(CONFIRM, async (route) => {
      calls += 1;
      if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Something broke' }) });
      return route.continue();
    });
    await openBooking(page);
    await bookToCard(page, { reference: ref });
    const card = actionCard(page);
    await card.getByTestId('assistant-action-confirm').click();
    const alert = card.getByTestId('assistant-action-error');
    await expect(alert).toContainText("That didn't go through. Please try again.");
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    expect((await tripsWithRef(request, ref)).total).toBe(0);
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    expect(calls).toBe(2);
    const found = await tripsWithRef(request, ref);
    expect(found.total).toBe(1);
    await expect(card.getByTestId('assistant-action-result')).toContainText(found.trips[0].number);
  });

  test('the answer is lost after the server booked: Try again ends with the booked reference and one trip', async ({ page, request }) => {
    const ref = `BK5L-${uniq()}`;
    let calls = 0;
    await page.route(CONFIRM, async (route) => {
      calls += 1;
      if (calls === 1) {
        await route.fetch(); // the server books it ...
        return route.abort('failed'); // ... but the answer never reaches the browser
      }
      return route.continue();
    });
    await openBooking(page);
    await bookToCard(page, { reference: ref });
    const card = actionCard(page);
    await card.getByTestId('assistant-action-confirm').click();
    const alert = card.getByTestId('assistant-action-error');
    await expect(alert).toBeVisible();
    expect((await tripsWithRef(request, ref)).total).toBe(1);
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    const found = await tripsWithRef(request, ref);
    expect(found.total).toBe(1);
    await expect(card.getByTestId('assistant-action-result')).toContainText(found.trips[0].number);
    await expect(card.getByTestId('assistant-action-result-link').first()).toHaveAttribute('href', new RegExp(`/shipments/${found.trips[0].id}$`));
    expect(calls).toBe(2);
  });

  test('a double click on Confirm books once', async ({ page, request }) => {
    const ref = `BK5D-${uniq()}`;
    let calls = 0;
    await page.route(CONFIRM, async (route) => {
      calls += 1;
      await route.continue();
    });
    await openBooking(page);
    await bookToCard(page, { reference: ref });
    const card = actionCard(page);
    await card.getByTestId('assistant-action-confirm').dblclick();
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    expect(calls).toBe(1);
    expect((await tripsWithRef(request, ref)).total).toBe(1);
  });

  test('preparing the summary fails: every answer is kept and Review booking again works', async ({ page, request }) => {
    const ref = `BK5P-${uniq()}`;
    let calls = 0;
    await page.route('**/api/assistant/guide/booking', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      calls += 1;
      if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Down for a moment' }) });
      return route.continue();
    });
    await openBooking(page);
    await chooseMethod(page, 'Broadcast');
    await fillRoute(page, LANE_B.pickup, LANE_B.drop);
    await chooseTruck(page, LANE_B.truck);
    await fillDetails(page, { material: 'Spices (packed)', qty: '30', unit: 'Cartons', weight: LANE_B.weight });
    await form(page).getByTestId('assistant-form-optional').locator('summary').click();
    await field(page, 'reference').getByRole('textbox').fill(ref);
    await expect(form(page).getByTestId('assistant-form-broadcast-count')).toBeVisible();
    await form(page).getByTestId('assistant-form-submit').click();

    await expect(lastReply(page)).toContainText('The booking summary could not be prepared');
    await expect(actionCard(page)).toHaveCount(0);
    // The form is back with all four answers (method, route, truck, details), nothing to type again.
    await expect(form(page)).toBeVisible();
    const rows = form(page).getByTestId('assistant-form-answer');
    await expect(rows).toHaveCount(4);
    await expect(rows.filter({ hasText: 'Details' })).toContainText('Spices (packed)');
    await expect(rows.filter({ hasText: 'Method' })).toContainText('Broadcast');
    await expect(rows.filter({ hasText: 'Truck' })).toContainText(LANE_B.truck);
    expect((await tripsWithRef(request, ref)).total).toBe(0);
    await review(page);
    await expect(actionCard(page)).toContainText(ref);
    expect(calls).toBe(2);
    await expect(replies(page)).toHaveCount(3);
  });
});

test.describe('Repeat a recent shipment', () => {
  test('opens at the method (never picked), keeps the truck only when suggested, asks date, time and quantity', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const material = `Rice bran oil ${uniq()}`;
    await book(anita, r, { materials: [{ name: material, packageQty: 20, packageUnit: 'Drums' }], weightTonnes: 16, bodyType: 'Closed Body' });

    const t = taps();
    await openBooking(page);
    const chip = lastReply(page).getByTestId('assistant-guide-recent').getByTestId('assistant-guide-option').filter({ hasText: material });
    await expect(chip).toBeVisible();
    await chip.click();
    t.n += 1;
    await expect(lastReply(page)).toContainText('I filled in the route, vehicle, body type, material, package unit and weight');
    await expect(lastReply(page)).toContainText('Choose how to book it first');
    const seen: number[] = [];
    await at(page, 1, seen);
    await expect(stepEl(page)).toHaveAttribute('data-step', 'method');
    await expect(field(page, 'sourcingMode').getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(answerRow(page, 'Route')).toContainText('Ambattur DC, Chennai → Hosur Plant, Bengaluru');
    await field(page, 'sourcingMode').getByRole('button', { name: /^Broadcast/ }).click();
    t.n += 1;
    // The route is answered; the truck is kept because it is suggested for Broadcast on this route, and is asked to be confirmed.
    await at(page, 3, seen);
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(truckCard(page, '32ft MXL')).toHaveAttribute('aria-pressed', 'true');
    await expect(field(page, 'bodyType').getByRole('combobox')).toHaveValue('Closed Body');
    await form(page).getByTestId('assistant-form-next').click();
    t.n += 1;
    await at(page, 4, seen);
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
    // Weight and unit are shown and can be changed; quantity, date and time are asked.
    await expect(field(page, 'material').locator('input')).toHaveValue(material);
    await expect(field(page, 'packageUnit').getByRole('combobox')).toHaveValue('Drums');
    await expect(field(page, 'weight').getByRole('spinbutton')).toHaveValue('16');
    await expect(field(page, 'weightUnit').getByRole('combobox')).toHaveValue('tonnes');
    await expect(field(page, 'packageQty').getByRole('spinbutton')).toHaveValue('');
    await expect(field(page, 'pickupDate').getByTestId('assistant-form-option').and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
    await expect(field(page, 'reportingAt').getByTestId('assistant-form-option').and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
    await fillDetails(page, { material: '', unit: '', weight: '', qty: '25' }, t);
    await review(page, t);
    await at(page, 5, seen);
    expect(seen).toEqual([1, 3, 4, 5]);
    const card = actionCard(page);
    await expect(card).toContainText('Closed Body');
    await expect(card).toContainText(material);
    await expect(card).toContainText('25 Drums');
    await card.getByRole('button', { name: 'Confirm booking' }).click();
    t.n += 1;
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    console.log(`TAPS repeat: ${t.n}`);
    const number = (((await card.getByTestId('assistant-action-result').textContent()) ?? '').match(/SH-\d+/) ?? [''])[0];
    const list = (await (await anita.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string; bodyType: string | null; weightTonnes: number; truckType: string }[] };
    expect(list.trips).toHaveLength(1);
    expect(list.trips[0]).toMatchObject({ bodyType: 'Closed Body', weightTonnes: 16, truckType: '32ft MXL' });
  });

  test('a repeated truck the chosen method does not suggest is dropped, the route is kept, and the person is told', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const master = (await (await anita.get('/vehicle-types')).json()) as { truckTypes: { name: string }[] };
    const offered = await apiSuggested(anita, 'BROADCAST', r.ambattur, r.hosur);
    const absent = master.truckTypes.map((x) => x.name).find((n) => !offered.has(n))!;
    expect(absent).toBeTruthy();
    await page.route('**/api/assistant/guide/booking-form', async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      json.recent = [{ label: 'Tea run · repeat', values: { pickup: LANE_A.pickup, drop: LANE_A.drop, truckType: absent, material: 'Tea' } }];
      await route.fulfill({ response: res, json });
    });
    await openBooking(page);
    await lastReply(page).getByTestId('assistant-guide-recent').getByTestId('assistant-guide-option').first().click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'method');
    await field(page, 'sourcingMode').getByRole('button', { name: /^Broadcast/ }).click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(truckCards(page).first()).toBeVisible();
    await expect(truckCards(page).and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
    await expect(answerRow(page, 'Route')).toContainText(LANE_A.pickup);
    await form(page).getByTestId('assistant-form-next').click();
    await expect(err(page, 'truckType')).toHaveText('Choose a truck.');
  });
});
