import type { APIRequestContext, Page } from '@playwright/test';
import { LOC, USERS, asUser, expect, test, uniq } from './helpers';
import * as chat from './chat.helpers';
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

test.describe('Repeat a recent shipment', () => {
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

// ---------- the same outcomes through today's short booking: five questions, then one card ----------

const carrierBox = (page: Page, name: string) => chat.askedCarriers(page).getByTestId('assistant-carrier-option').filter({ hasText: name });
const panelShot = (page: Page, name: string) => page.getByTestId('assistant-panel').screenshot({ path: `../docs/assistant/screenshots/${SHOTS}/${name}.png` });
/** The five answers for a lane, up to the pending card. */
async function toCard(page: Page, lane = LANE_B, material = 'Spices (packed)') {
  await chat.startBooking(page, USERS.shipperHead);
  await chat.bookToCard(page, { pickup: lane.pickup, drop: lane.drop, material, weight: `${lane.weight} tonnes` });
}
async function toCardWithRef(page: Page, ref: string) {
  await toCard(page);
  await (await chat.addDetail(page, 'reference')).getByRole('textbox').fill(ref);
  await chat.saveDetail(page);
  await expect(chat.line(page, 'Reference')).toContainText(ref);
}
/** The same, on a route of the test's own (typed, as its places are new). */
async function ownToCard(page: Page, from: string, to: string, weight: string) {
  await chat.startBooking(page, USERS.shipperHead);
  await chat.say(page, from);
  await chat.asked(page, 'Drop to?');
  await chat.say(page, to);
  await chat.asked(page, 'Material?');
  await chat.say(page, 'Wheat atta');
  await chat.asked(page, 'Weight?');
  await chat.say(page, weight);
  await chat.asked(page, 'Pickup time?');
  await chat.lastReply(page).getByTestId('assistant-picker-ok').click();
  await expect(chat.summary(page)).toHaveAttribute('data-status', 'PENDING');
}
async function tripByNumber(request: APIRequestContext, number: string) {
  const anita = await asUser(request, USERS.shipperHead);
  const list = (await (await anita.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string }[] };
  expect(list.trips).toHaveLength(1);
  return (await tripDetail(request, list.trips[0].id)).trip;
}

test.describe('Short booking: what is booked', () => {
  test('Broadcast: questions one at a time, nothing booked before Confirm, the trip has what was chosen', async ({ page, request }) => {
    const ref = `BK5-${uniq()}`;
    await toCard(page, LANE_A, 'Wheat atta');
    await chat.useMode(page, 'Broadcast');
    await chat.changeLine(page, 'material', async (e) => {
      await e.getByLabel('Packages', { exact: true }).fill('200');
      await e.getByLabel('Package unit').selectOption('Bags');
    });
    await (await chat.addDetail(page, 'bodyType')).getByRole('combobox').selectOption('Closed Body');
    await chat.saveDetail(page);
    for (const [key, value] of [['reference', ref], ['deliveryOrderNo', 'DO-7781'], ['receiverContact', 'Ramesh Naidu, 98450 12345'], ['notes', 'Unload before 6 pm at gate 2']]) {
      await (await chat.addDetail(page, key)).getByRole('textbox').fill(value);
      await chat.saveDetail(page);
    }
    const card = chat.summary(page);
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    for (const text of [LANE_A.pickup, LANE_A.drop, 'Wheat atta', '200 Bags', '16 t', 'Closed Body', ref, 'DO-7781', 'Ramesh Naidu', 'Unload before 6 pm', 'Broadcast']) await expect(card).toContainText(text);
    await expect(chat.lastReply(page)).toContainText('Tap Confirm booking when ready.');
    await panelShot(page, '07-review');
    expect((await tripsWithRef(request, ref)).total).toBe(0); // nothing exists before Confirm
    const number = await chat.confirmBooking(page);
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

  test('Contract: the carriers with their rates are on the card and only the ticked are offered the load', async ({ page, request }) => {
    await toCard(page, LANE_A, 'Wheat atta');
    await chat.useMode(page, 'Contract');
    await expect(chat.askedCarriers(page).getByTestId('assistant-carrier-option')).toHaveCount(LANE_A.carriers);
    await expect(carrierBox(page, 'Deccan Freight Carriers')).toContainText('₹43,800');
    await expect(carrierBox(page, 'Kaveri Roadlines')).toContainText('₹44,500');
    await expect(carrierBox(page, 'NorthStar')).toContainText('₹45,200');
    await carrierBox(page, 'NorthStar').getByRole('checkbox').uncheck();
    await expect(carrierBox(page, 'NorthStar').getByRole('checkbox')).not.toBeChecked();
    await expect(carrierBox(page, 'Deccan Freight Carriers').getByRole('checkbox')).toBeChecked();
    await expect(carrierBox(page, 'Kaveri Roadlines').getByRole('checkbox')).toBeChecked();
    await panelShot(page, '05-details-contract');
    await expect(chat.userBubbles(page)).toHaveCount(6); // Book a shipment and the five answers, nothing else asked
    const number = await chat.confirmBooking(page);
    const trip = await tripByNumber(request, number);
    expect(trip).toMatchObject({ truckType: '32ft MXL', weightTonnes: 16, sourcingMode: 'CONTRACT' });
    // NorthStar was not ticked: its portal user does not see the load.
    const northstar = await asUser(request, USERS.otherCarrier);
    const seenByNorthstar = (await (await northstar.get(`/trips?days=0&q=${number}`)).json()) as { trips?: unknown[]; total?: number };
    expect(seenByNorthstar.total ?? seenByNorthstar.trips?.length ?? 0).toBe(0);
  });

  test('no optional field is needed: Broadcast books with only the five answers', async ({ page, request }) => {
    await toCard(page);
    await chat.useMode(page, 'Broadcast');
    await expect(chat.summary(page)).not.toContainText('Body type');
    await expect(chat.userBubbles(page)).toHaveCount(6); // Book a shipment and the five answers, nothing else asked
    const number = await chat.confirmBooking(page);
    const trip = await tripByNumber(request, number);
    expect(trip).toMatchObject({ truckType: '32ft SXL', weightTonnes: 8, sourcingMode: 'BROADCAST', status: 'QUOTES_REQUESTED' });
    expect(trip.bodyType ?? null).toBeNull();
    expect(trip.reference ?? null).toBeNull();
  });
});

test.describe('Short booking: contract carriers follow the route and date', () => {
  test('only carriers with a rate are listed, equal to lane-info; the date can add a carrier; the choice stays', async ({ page, request }) => {
    const w = await world(request);
    const later = await w.carrier('Latestart');
    giveFleet([later.id]);
    await w.card(later.id, [w.line(21000)], { validFrom: dayIn(5) });
    await ownToCard(page, w.from, w.to, '10 tonnes');
    await chat.useMode(page, 'Contract');
    const lane = async (date: string) => {
      const q = new URLSearchParams({ pickupAddressId: w.pickup.id, dropAddressId: w.drop.id, truckType: '32ft MXL', pickupDate: date });
      return ((await (await w.anita.get(`/bookings/lane-info?${q}`)).json()) as { contract: { carriers: { name: string; rate: number }[] } }).contract.carriers;
    };
    const listed = async (date: string) => {
      const carriers = await lane(date);
      await expect(chat.askedCarriers(page).getByTestId('assistant-carrier-option')).toHaveCount(carriers.length);
      for (const c of carriers) await expect(carrierBox(page, c.name)).toContainText(`₹${c.rate.toLocaleString('en-IN')}`);
      return carriers.map((c) => c.name).sort();
    };
    expect(await listed(dayIn(1))).toEqual([w.a.name, w.b.name].sort()); // no Charlie (no 32ft MXL rate), Latestart has not started
    await carrierBox(page, w.b.name).getByRole('checkbox').uncheck();
    await chat.changeLine(page, 'pickupDate', (e) => e.locator('input[type="datetime-local"]').fill(`${dayIn(10)}T09:00`));
    await expect(carrierBox(page, later.name)).toBeVisible();
    expect(await listed(dayIn(10))).toContain(later.name);
    await expect(carrierBox(page, w.a.name).getByRole('checkbox')).toBeChecked();
    await expect(carrierBox(page, w.b.name).getByRole('checkbox')).not.toBeChecked();
    await expect(carrierBox(page, later.name).getByRole('checkbox')).not.toBeChecked(); // never ticked for the person
  });

  test('the load is offered only to the ticked carriers', async ({ page, request }) => {
    const w = await world(request);
    await ownToCard(page, w.from, w.to, '10 tonnes');
    await chat.useMode(page, 'Contract');
    await expect(chat.askedCarriers(page).getByTestId('assistant-carrier-option')).toHaveCount(2); // Alpha and Bravo
    await carrierBox(page, w.a.name).getByRole('checkbox').uncheck();
    const number = await chat.confirmBooking(page);
    const offeredTo = JSON.stringify(await tripByNumber(request, number));
    expect(offeredTo).toContain(w.b.name);
    expect(offeredTo).not.toContain(w.a.name);
    expect(offeredTo).not.toContain(w.c.name);
  });

  test('typed details stay after a late route change; a tick that is no longer valid is cleared and the person is told', async ({ page, request }) => {
    const w = await world(request);
    await ownToCard(page, w.from, w.to, '10 tonnes');
    await chat.useMode(page, 'Contract');
    await chat.changeLine(page, 'material', async (e) => {
      await e.getByLabel('Packages', { exact: true }).fill('12');
      await e.getByLabel('Package unit').selectOption('Bags');
    });
    const when = (await chat.line(page, 'Pickup time').innerText()).trim();
    await expect(carrierBox(page, w.a.name).getByRole('checkbox')).toBeChecked();
    // Another route where only Bravo has a rate.
    await chat.changeLine(page, 'drop', (e) => e.getByRole('combobox').selectOption(w.toOther));
    await expect(chat.line(page, 'Drop')).toContainText(w.otherDrop.name);
    await expect(chat.askedCarriers(page).getByTestId('assistant-carrier-option')).toHaveCount(1);
    await expect(carrierBox(page, w.b.name).getByRole('checkbox')).toBeChecked();
    await expect(chat.line(page, 'Material')).toContainText('Wheat atta');
    await expect(chat.summary(page)).toContainText('12 Bags');
    await expect(chat.line(page, 'Weight')).toContainText('10 t');
    await expect(chat.line(page, 'Pickup time')).toHaveText(when, { useInnerText: true });
    await expect(page.getByTestId('assistant-panel')).toContainText(new RegExp(`${w.a.name}.*(no rate|unticked)`));
  });
});

test.describe('Short booking: missing or wrong answers', () => {
  test('the same place twice is refused', async ({ page, request }) => {
    // A place that can be either end (the seed pickups are pickup only).
    const anita = await asUser(request, USERS.shipperHead);
    const name = `Either end ${uniq()}`;
    expect((await anita.post('/addresses', { ...LOC, name, city: 'Nashik', line1: 'Test road', kind: 'BOTH' })).status()).toBe(201);
    await chat.startBooking(page, USERS.shipperHead);
    await chat.say(page, name);
    await chat.asked(page, 'Drop to?');
    await expect(await chat.offered(page, `${name}, Nashik`)).toHaveCount(0);
    await chat.say(page, name);
    await chat.asked(page, 'That is already your pickup.');
    await chat.say(page, LANE_B.drop.split(',')[0]!);
    await chat.asked(page, 'Material?');
  });

  test('packages must be whole, weight above 0 and within a truck, Contract needs a carrier; all correctable', async ({ page }) => {
    await toCard(page, LANE_A, 'Wheat atta');
    await chat.useMode(page, 'Contract');
    const card = chat.summary(page);
    const editor = card.getByTestId('summary-editor');
    const error = card.getByTestId('summary-error');
    const save = card.getByTestId('summary-save');
    await card.locator('[data-testid="summary-edit"][data-key="material"]').first().click();
    await editor.getByLabel('Package unit').selectOption('Bags');
    for (const bad of ['2.5', '0']) {
      await editor.getByLabel('Packages', { exact: true }).fill(bad);
      await save.click();
      await expect(error).toHaveText('Packages must be a whole number.');
    }
    await editor.getByLabel('Packages', { exact: true }).fill('40');
    await save.click();
    await expect(editor).toHaveCount(0);
    await card.locator('[data-testid="summary-edit"][data-key="weight"]').first().click();
    const weight = editor.getByLabel('Weight', { exact: true });
    await weight.fill('0');
    await save.click();
    await expect(error).toHaveText('Weight must be more than zero.');
    await weight.fill('60.5');
    await save.click();
    await expect(error).toHaveText('Weight must be more than 0 and at most 60 tonnes.');
    await editor.getByLabel('Weight unit').selectOption('kg');
    await weight.fill('60500');
    await save.click();
    await expect(error).toHaveText('Weight must be more than 0 and at most 60,000 kg.');
    await weight.fill('16000');
    await save.click();
    await expect(editor).toHaveCount(0);
    await (await chat.addDetail(page, 'budget')).getByRole('spinbutton').fill('-5');
    await save.click();
    await expect(error).toHaveText('Budget must be more than zero.');
    await card.getByTestId('summary-cancel').click();
    const boxes = chat.askedCarriers(page).getByRole('checkbox');
    for (let i = 0; i < LANE_A.carriers; i++) await boxes.nth(i).uncheck();
    await expect(card.getByTestId('assistant-action-confirm')).toBeDisabled();
    await carrierBox(page, 'Kaveri Roadlines').getByRole('checkbox').check();
    await expect(card.getByTestId('assistant-action-confirm')).toBeEnabled();
  });
});

test.describe('Short booking: when Confirm or the summary fails', () => {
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
    await toCardWithRef(page, ref);
    const card = chat.summary(page);
    await card.getByTestId('assistant-action-confirm').click();
    const alert = card.getByTestId('assistant-action-error');
    await expect(alert).toContainText("That didn't go through. Please try once more.");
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
        await route.fetch();
        return route.abort('failed');
      }
      return route.continue();
    });
    await toCardWithRef(page, ref);
    const card = chat.summary(page);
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
    await toCardWithRef(page, ref);
    const card = chat.summary(page);
    await card.getByTestId('assistant-action-confirm').dblclick();
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    expect(calls).toBe(1);
    expect((await tripsWithRef(request, ref)).total).toBe(1);
  });

  test('preparing the summary fails: every answer is kept and trying again works', async ({ page }) => {
    let calls = 0;
    await page.route('**/api/assistant/guide/booking', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      calls += 1;
      if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Down for a moment' }) });
      return route.continue();
    });
    await chat.startBooking(page, USERS.shipperHead);
    await chat.choose(page, LANE_B.pickup);
    await chat.choose(page, LANE_B.drop);
    await chat.say(page, 'Spices (packed)');
    await chat.say(page, '8 tonnes');
    await chat.lastReply(page).getByTestId('assistant-picker-ok').click();
    await chat.asked(page, 'Shall I try again?');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    await chat.choose(page, 'Try again');
    const card = chat.summary(page);
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    for (const text of [LANE_B.pickup, LANE_B.drop, 'Spices (packed)', '8 t']) await expect(card).toContainText(text);
    expect(calls).toBe(2);
  });
});

test.describe('Short booking: repeat a past shipment', () => {
  test('a past trip on the route is one tap and brings its goods, weight and body type', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const material = `Rice bran oil ${uniq()}`;
    await book(anita, r, { materials: [{ name: material, packageQty: 20, packageUnit: 'Drums' }], weightTonnes: 16, bodyType: 'Closed Body' });
    await chat.startBooking(page, USERS.shipperHead);
    await chat.choose(page, LANE_A.pickup);
    await chat.choose(page, LANE_A.drop);
    await chat.asked(page, 'Your past trips on this route:');
    await chat.choose(page, new RegExp(material)); // same as last time: the card, at the next valid day and usual time
    const card = chat.summary(page);
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    for (const text of [material, '16 t', LANE_A.pickup, LANE_A.drop]) await expect(card).toContainText(text);
    const number = await chat.confirmBooking(page);
    const trip = await tripByNumber(request, number);
    expect(trip).toMatchObject({ bodyType: 'Closed Body', weightTonnes: 16, truckType: '32ft MXL' });
    // The packages are booked again too (the card does not list them).
    if (trip.materials) expect(trip.materials[0]).toMatchObject({ name: material, packageQty: 20, packageUnit: 'Drums' });
  });
});
