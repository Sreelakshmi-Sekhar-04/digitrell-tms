import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, test, uniq } from './helpers';
import { book, carrierAccepts, refs } from './trips.helpers';
import {
  LANE_A, LANE_B, apiSuggested, bookToCard, card, cardLine, changeTruck, chooseMode, dayIn, fillTrip, lastReply, openBooking,
  ownRoute, replies, tripForm, tripsWithRef, world, type Suggested,
} from './assistant.booking-steps.helpers';
import { clickBook, confirmCard, openChat, skipHistory } from './assistant.simple.helpers';

/**
 * The booking in the chat (the simple flow): mode choice, one trip form (route, date and slot, goods and
 * weight; the first truck that fits is assigned), then the review card and Confirm. These are the business rules behind it: nothing is booked
 * before Confirm, the trip has what was chosen, the trucks offered are the ones the route-availability API gives for the
 * method and route, a contract load goes only to the carrier(s) named on the card, and a failed or doubled Confirm books
 * once. The screens and the typed, spoken and history entries are covered in assistant.simple-booking.ui.spec.ts.
 * Seed lanes of Anita's company: Ambattur DC to Hosur Plant (32ft MXL, three contract carriers) and Chakan Warehouse to
 * Medchal DC (32ft SXL, two). Other tests make their own cities, carriers and contracts so counts never depend on other specs.
 */
type Detail = {
  trip: { id: string; number: string; reference: string | null; bodyType: string | null; truckType: string; weightTonnes: number; sourcingMode: string; status: string; pickup: { name: string }; drop: { name: string }; materials?: { name: string; packageQty: number; packageUnit: string }[] };
};
async function tripDetail(request: APIRequestContext, id: string) {
  const anita = await asUser(request, USERS.shipperHead);
  return (await (await anita.get(`/trips/${id}`)).json()) as Detail;
}
/** The truck choices the review card offers (its Truck editor), then the editor is closed. */
const truckOptions = async (page: Page) => {
  await card(page).locator('[data-testid="summary-edit"][data-key="truckType"]').click();
  const editor = card(page).getByTestId('summary-editor');
  const list = (await editor.locator('select option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).filter(Boolean);
  await editor.getByTestId('summary-cancel').click();
  return list;
};
/** Adds one optional detail on the review card ("+ Add a detail"). */
async function addDetail(page: Page, key: string, text: string) {
  await card(page).getByTestId('summary-add').selectOption(key);
  const editor = card(page).getByTestId('summary-editor');
  await editor.getByRole('textbox').fill(text);
  await editor.getByTestId('summary-save').click();
  await expect(card(page)).toContainText(text);
}

test.describe('Broadcast and Contract: review, confirm, and what the trip holds', () => {
  test('Broadcast: nothing booked before Confirm, the trip has what was chosen, and the card opens it', async ({ page, request }) => {
    const ref = `BK-${uniq()}`;
    await openBooking(page);
    await bookToCard(page, { lane: LANE_A, mode: 'Broadcast', cargo: { material: 'Wheat atta', qty: '200', unit: 'Bags', weight: LANE_A.weight } });
    await addDetail(page, 'reference', ref);
    for (const text of [LANE_A.pickup, LANE_A.drop, 'Wheat atta', '16 t', ref, 'Broadcast']) await expect(card(page)).toContainText(text);
    await expect(lastReply(page)).toContainText('Nothing is booked until then');
    // Nothing exists before Confirm.
    expect((await tripsWithRef(request, ref)).total).toBe(0);
    await card(page).getByRole('button', { name: 'Confirm booking' }).click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    const result = card(page).getByTestId('assistant-action-result');
    await expect(result).toContainText(/Booked SH-\d+/);
    const number = ((await result.textContent()) ?? '').match(/SH-\d+/)![0];
    const found = await tripsWithRef(request, ref);
    expect(found.total).toBe(1);
    expect(found.trips[0].number).toBe(number);
    const { trip } = await tripDetail(request, found.trips[0].id);
    expect(trip).toMatchObject({ reference: ref, truckType: '32ft MXL', weightTonnes: 16, sourcingMode: 'BROADCAST' });
    expect(trip.pickup.name).toBe('Ambattur DC');
    expect(trip.drop.name).toBe('Hosur Plant');
    if (trip.materials) expect(trip.materials[0]).toMatchObject({ name: 'Wheat atta', packageQty: 200, packageUnit: 'Bags' });
    await card(page).getByTestId('assistant-action-result-link').first().click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${found.trips[0].id}$`));
    await expect(page.getByText(number).first()).toBeVisible();
  });

  test('Contract: the carrier is named on the card, others can be added there, and only the named carriers are offered the load', async ({ page, request }) => {
    const asked: string[] = [];
    page.on('request', (rq) => {
      const u = new URL(rq.url());
      if (/\/assistant\/guide\/(booking-carriers|route-availability)$/.test(u.pathname)) asked.push(u.pathname);
    });
    await openBooking(page);
    await chooseMode(page, 'Contract');
    // Before the route is known the server is not asked about carriers or trucks, and none is shown.
    expect(asked).toEqual([]);
    await expect(tripForm(page).getByRole('checkbox')).toHaveCount(0);
    await fillTrip(page, { pickup: LANE_A.pickup, drop: LANE_A.drop, material: 'Wheat atta', qty: '120', unit: 'Cartons', weight: LANE_A.weight });
    await expect(card(page)).toBeVisible();
    if (!(await cardLine(page, 'Truck').innerText()).includes(LANE_A.truck)) await changeTruck(page, LANE_A.truck);
    expect(asked.length).toBeGreaterThan(0);
    // The carrier with a contract rate is on the card, marked as suggested, with its rate.
    const carriers = card(page).locator('[data-testid="assistant-action-line"]').filter({ hasText: 'Carrier search' });
    await expect(carriers).toContainText('Contract');
    await expect(carriers).toContainText('Kaveri Roadlines');
    await expect(carriers).toContainText('₹44,500');
    // Edit the carriers on the card: all three have a rate for this route, truck and date; choose Deccan and Kaveri, not NorthStar.
    await card(page).locator('[data-testid="summary-edit"][data-key="contracts"]').click();
    const editor = card(page).getByTestId('summary-editor');
    const boxes = editor.getByRole('checkbox');
    await expect(boxes).toHaveCount(LANE_A.carriers);
    await expect(editor.locator('label').filter({ hasText: 'Deccan Freight Carriers' })).toContainText('₹43,800');
    await expect(editor.locator('label').filter({ hasText: 'NorthStar Logistics' })).toContainText('₹45,200');
    await editor.locator('label').filter({ hasText: 'Deccan Freight Carriers' }).getByRole('checkbox').check();
    await editor.getByTestId('summary-save').click();
    await expect(carriers).toContainText('Deccan Freight Carriers');
    await expect(carriers).toContainText('Kaveri Roadlines');
    await expect(carriers).not.toContainText('NorthStar');
    await card(page).getByRole('button', { name: 'Confirm booking' }).click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    const number = (((await card(page).getByTestId('assistant-action-result').textContent()) ?? '').match(/SH-\d+/) ?? [''])[0];
    expect(number).toMatch(/^SH-\d+$/);

    const anita = await asUser(request, USERS.shipperHead);
    const list = (await (await anita.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string }[] };
    expect(list.trips).toHaveLength(1);
    const { trip } = await tripDetail(request, list.trips[0].id);
    expect(trip).toMatchObject({ truckType: '32ft MXL', weightTonnes: 16, sourcingMode: 'CONTRACT' });
    // NorthStar was not chosen: its portal user does not see the load.
    const northstar = await asUser(request, USERS.otherCarrier);
    const seenByNorthstar = (await (await northstar.get(`/trips?days=0&q=${number}`)).json()) as { trips?: unknown[]; total?: number };
    expect(seenByNorthstar.total ?? seenByNorthstar.trips?.length ?? 0).toBe(0);
  });

  test('no optional field is needed: Broadcast books with only the required answers', async ({ page, request }) => {
    await openBooking(page);
    await bookToCard(page, { lane: LANE_B, mode: 'Broadcast', cargo: { material: 'Spices (packed)', qty: '40', unit: 'Cartons' } });
    await expect(card(page)).not.toContainText('Body type:');
    await card(page).getByRole('button', { name: 'Confirm booking' }).click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    const number = (((await card(page).getByTestId('assistant-action-result').textContent()) ?? '').match(/SH-\d+/) ?? [''])[0];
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
  test('they equal GET route-availability for the method and route; they differ by method and by route', async ({ page, request }) => {
    const w = await world(request);
    const expected: Record<string, Suggested> = {
      contractD: await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.drop.id),
      broadcastD: await apiSuggested(w.anita, 'BROADCAST', w.pickup.id, w.drop.id),
      contractO: await apiSuggested(w.anita, 'CONTRACT', w.pickup.id, w.otherDrop.id),
    };
    // The data allows the differences the test claims.
    expect([...expected.contractD!.keys()].sort()).toEqual(['19ft', '32ft MXL']);
    expect([...expected.broadcastD!.keys()].sort()).toEqual(['19ft', '32ft MXL', '32ft SXL']);
    expect([...expected.contractO!.keys()]).toEqual(['32ft MXL']);

    const trucksFor = async (mode: 'Contract' | 'Broadcast', drop: string) => {
      await page.getByTestId('assistant-new-chat').click();
      await clickBook(page);
      await skipHistory(page);
      await chooseMode(page, mode);
      await fillTrip(page, { pickup: w.from, drop, weight: '5' });
      await expect(card(page)).toBeVisible();
      return (await truckOptions(page)).sort();
    };
    await openBooking(page);
    await chooseMode(page, 'Contract');
    await fillTrip(page, { pickup: w.from, drop: w.to, weight: '5' });
    await expect(card(page)).toBeVisible();
    expect((await truckOptions(page)).sort()).toEqual([...expected.contractD!.keys()].sort()); // a lane carrier is not on contract
    // Another route, the same method.
    expect(await trucksFor('Contract', w.toOther)).toEqual([...expected.contractO!.keys()].sort());
    // Another method on the first route: Broadcast also asks the lane carriers.
    expect(await trucksFor('Broadcast', w.to)).toEqual([...expected.broadcastD!.keys()].sort());
  });

  test('truck options come from the master, and a truck outside the route is never listed', async ({ page, request }) => {
    const demo = await asUser(request, USERS.demoHead);
    const master = (await (await demo.get('/vehicle-types')).json()) as { truckTypes: { name: string; capacity: string | null }[] };
    await openBooking(page, USERS.demoHead);
    await chooseMode(page, 'Contract');
    await fillTrip(page, { pickup: 'Sriperumbudur Plant, Chennai', drop: 'Whitefield DC, Bengaluru', weight: '5' });
    await expect(card(page)).toBeVisible();
    const shown = await truckOptions(page);
    expect(shown.length).toBeGreaterThan(0);
    const names = master.truckTypes.map((x) => x.name);
    for (const n of shown) expect(names).toContain(n); // only master types
    expect(shown.length).toBeLessThan(names.length); // and only those on this route
    for (const old of ['14ft', '17ft', '20ft SXL', '22ft', '24ft']) expect(shown).not.toContain(old);
  });
});

test.describe('Contract carriers follow the route, truck and date', () => {
  test('only carriers with a rate for them are offered, equal to lane-info; the card names exactly the chosen ones', async ({ page, request }) => {
    const w = await world(request);
    await openBooking(page);
    await chooseMode(page, 'Contract');
    await fillTrip(page, { pickup: w.from, drop: w.to, weight: '5', material: 'Spices', qty: '10', unit: 'Cartons' });
    await expect(card(page)).toBeVisible();
    if (!(await cardLine(page, 'Truck').innerText()).includes('19ft')) await changeTruck(page, '19ft');
    // The carriers with a rate for 19ft on this route (Bravo and Charlie) are the choices on the card, as lane-info says.
    const q = new URLSearchParams({ pickupAddressId: w.pickup.id, dropAddressId: w.drop.id, truckType: '19ft', pickupDate: dayIn(1) });
    const info = (await (await w.anita.get(`/bookings/lane-info?${q}`)).json()) as { contract: { carriers: { name: string; rate: number }[] } };
    expect(info.contract.carriers.map((c) => c.name).sort()).toEqual([w.b.name, w.c.name].sort());
    await card(page).locator('[data-testid="summary-edit"][data-key="contracts"]').click();
    const editor = card(page).getByTestId('summary-editor');
    await expect(editor.getByRole('checkbox')).toHaveCount(2);
    for (const c of info.contract.carriers) await expect(editor.locator('label').filter({ hasText: c.name })).toContainText(`₹${c.rate.toLocaleString('en-IN')}`);
    await expect(editor.locator('label').filter({ hasText: w.a.name })).toHaveCount(0); // Alpha has no 19ft rate
    // Charlie only.
    for (const c of info.contract.carriers) {
      const box = editor.locator('label').filter({ hasText: c.name }).getByRole('checkbox');
      if (c.name === w.c.name) await box.check();
      else await box.uncheck();
    }
    await editor.getByTestId('summary-save').click();
    const line = card(page).locator('[data-testid="assistant-action-line"]').filter({ hasText: 'Carrier search' });
    await expect(line).toContainText(w.c.name);
    await expect(line).not.toContainText(w.b.name);
    await expect(line).not.toContainText(w.a.name);
  });

  test('a later date, when a contract has started, adds that carrier', async ({ page, request }) => {
    const w = await world(request);
    const later = await w.carrier('Latestart');
    await w.card(later.id, [w.line(21000)], { validFrom: dayIn(5) }); // a contract that starts in five days
    const carriersOn = async (date: string) => {
      await page.getByTestId('assistant-new-chat').click();
      await clickBook(page);
      await skipHistory(page);
      await chooseMode(page, 'Contract');
      await fillTrip(page, { pickup: w.from, drop: w.to, date, weight: '10', material: 'Spices', qty: '10', unit: 'Cartons' });
      await expect(card(page)).toBeVisible();
      if (!(await cardLine(page, 'Truck').innerText()).includes('32ft MXL')) await changeTruck(page, '32ft MXL');
      await card(page).locator('[data-testid="summary-edit"][data-key="contracts"]').click();
      const editor = card(page).getByTestId('summary-editor');
      await expect(editor.getByRole('checkbox').first()).toBeVisible();
      const names = await editor.locator('label span.truncate').allTextContents();
      await editor.getByTestId('summary-cancel').click();
      return names.map((n) => n.trim()).sort();
    };
    await openBooking(page);
    // Charlie has no 32ft MXL rate; Latestart has not started on the first date.
    expect(await carriersOn(dayIn(1))).toEqual([w.a.name, w.b.name].sort());
    expect(await carriersOn(dayIn(10))).toEqual([w.a.name, w.b.name, later.name].sort());
  });
});

test.describe('No truck for the route', () => {
  test('a route nobody runs says so and offers no truck; another route with a lane carrier can go by Broadcast', async ({ page, request }) => {
    const w = await ownRoute(request);
    // A lane carrier on o to `other` only: there Contract has no truck but Broadcast would reach one carrier.
    const lone = await w.carrier('Laneonly');
    expect((await w.anita.post('/lanes', { origin: w.o, destination: w.other, truckType: '32ft MXL', carrierIds: [lone.id] })).status()).toBe(201);
    // Nobody on o to d at all.
    await openBooking(page);
    await chooseMode(page, 'Contract');
    await fillTrip(page, { pickup: w.label(w.pickup), drop: w.label(w.drop) });
    // The chat says so and offers to change the route; no truck list and no card is made for a route nobody runs.
    await expect(lastReply(page)).toContainText('No matching truck availability found for this route');
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: 'Change route' })).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    // The route with the lane carrier offers its truck for Broadcast.
    await page.getByTestId('assistant-new-chat').click();
    await clickBook(page);
    await skipHistory(page);
    await chooseMode(page, 'Broadcast');
    await fillTrip(page, { pickup: w.label(w.pickup), drop: w.label(w.otherDrop), weight: '5' });
    await expect(card(page)).toBeVisible();
    expect(await truckOptions(page)).toEqual(['32ft MXL']);
  });
});

test.describe('Wrong answers are refused, and can be corrected', () => {
  test('weight above 60 tonnes, zero, or a missing package count keeps Continue from booking; a fix goes on', async ({ page }) => {
    await openBooking(page);
    await chooseMode(page, 'Broadcast');
    // Zero is not a weight: no card is made, the same form comes back with the other values kept.
    await fillTrip(page, { weight: '0' });
    await expect(card(page)).toHaveCount(0);
    await expect(lastReply(page)).toContainText(/weight/i);
    let g = tripForm(page);
    await expect(g.getByTestId('assistant-route-pickup')).toHaveValue(LANE_B.pickup);
    await expect(g.getByTestId('assistant-field-material')).toHaveValue('Spices');
    // Over the limit: refused with the limit named, nothing is proposed.
    await g.getByTestId('assistant-field-weight').fill('61');
    await g.getByTestId('assistant-group-ok').click();
    await expect(card(page)).toHaveCount(0);
    await expect(lastReply(page)).toContainText(/60/);
    // A valid weight goes on to the review.
    g = tripForm(page);
    await expect(g.getByTestId('assistant-field-material')).toHaveValue('Spices');
    await g.getByTestId('assistant-field-weight').fill('8');
    await g.getByTestId('assistant-group-ok').click();
    await expect(card(page)).toBeVisible();
    await expect(cardLine(page, 'Weight')).toContainText('8 t');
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
    await bookToCard(page);
    await addDetail(page, 'reference', ref);
    await card(page).getByTestId('assistant-action-confirm').click();
    const alert = card(page).getByTestId('assistant-action-error');
    await expect(alert).toContainText("That didn't go through.");
    await expect(card(page)).toHaveAttribute('data-status', 'PENDING');
    expect((await tripsWithRef(request, ref)).total).toBe(0);
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    expect(calls).toBe(2);
    const found = await tripsWithRef(request, ref);
    expect(found.total).toBe(1);
    await expect(card(page).getByTestId('assistant-action-result')).toContainText(found.trips[0].number);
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
    await bookToCard(page);
    await addDetail(page, 'reference', ref);
    await card(page).getByTestId('assistant-action-confirm').click();
    const alert = card(page).getByTestId('assistant-action-error');
    await expect(alert).toBeVisible();
    expect((await tripsWithRef(request, ref)).total).toBe(1);
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    const found = await tripsWithRef(request, ref);
    expect(found.total).toBe(1);
    await expect(card(page).getByTestId('assistant-action-result')).toContainText(found.trips[0].number);
    await expect(card(page).getByTestId('assistant-action-result-link').first()).toHaveAttribute('href', new RegExp(`/shipments/${found.trips[0].id}$`));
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
    await bookToCard(page);
    await addDetail(page, 'reference', ref);
    await card(page).getByTestId('assistant-action-confirm').dblclick();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    expect(calls).toBe(1);
    expect((await tripsWithRef(request, ref)).total).toBe(1);
  });
});

test.describe('Repeat a recent shipment', () => {
  test('the latest shipment is offered first; one tap brings its route, truck and goods to a review that is checked again, and the original stays as it was', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const material = `Zq bran oil ${uniq()}`;
    const past = await book(anita, r, { sourcingMode: 'CONTRACT', carrierIds: [r.kaveri], materials: [{ name: material, packageQty: 20, packageUnit: 'Drums' }], weightTonnes: 16 });
    expect((await carrierAccepts(request, past.number, r.kaveri)).status()).toBe(200);
    const original = await tripDetail(request, past.id);

    await openChat(page);
    await clickBook(page);
    await expect(lastReply(page)).toContainText('Based on your previous shipments');
    const latest = lastReply(page).getByTestId('assistant-chip').first();
    await expect(latest).toContainText(past.number);
    await expect(latest).toContainText(material);
    await expect(latest).toContainText('Kaveri Roadlines');
    await latest.click();
    // The repeat is a draft: the mode is never picked for the user, and nothing is booked yet.
    await expect(lastReply(page)).toContainText(`a new booking like ${past.number}`);
    expect((await tripsWithRef(request, material)).total).toBe(1);
    await chooseMode(page, 'Contract');
    // The one form comes with the whole shipment filled; the next valid day at the usual time is suggested, to keep or change.
    const form = tripForm(page);
    await expect(form.getByTestId('assistant-date')).not.toHaveValue('');
    await expect(form.getByTestId('assistant-route-pickup')).toHaveValue('Ambattur DC, Chennai');
    await expect(form.getByTestId('assistant-field-material')).toHaveValue(material);
    await expect(form.getByTestId('assistant-field-packageQty')).toHaveValue('20');
    await expect(form.getByTestId('assistant-field-weight')).toHaveValue('16');
    await form.getByTestId('assistant-group-ok').click();
    // The review: the contract carrier is offered the load again.
    await expect(card(page)).toBeVisible();
    await expect(cardLine(page, 'Material')).toContainText(`${material} (20 Drums)`);
    // The goods went through the one form and Continue: the user's answer now, not a suggestion. The truck is assigned.
    await expect(cardLine(page, 'Material').getByTestId('summary-suggested')).toHaveCount(0);
    await expect(cardLine(page, 'Truck')).toContainText('32ft MXL');
    await expect(cardLine(page, 'Pickup')).toContainText('Ambattur DC');
    await expect(cardLine(page, 'Carrier search')).toContainText('Kaveri Roadlines');
    const number = await confirmCard(page);
    expect(number).not.toBe(past.number);
    expect((await tripsWithRef(request, material)).total).toBe(2);
    const list = (await (await anita.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string }[] };
    const { trip } = await tripDetail(request, list.trips[0].id);
    expect(trip).toMatchObject({ truckType: '32ft MXL', weightTonnes: 16, sourcingMode: 'CONTRACT' });
    expect(trip.materials![0]).toMatchObject({ name: material, packageQty: 20, packageUnit: 'Drums' });
    // The shipment it was made from is unchanged.
    expect((await tripDetail(request, past.id)).trip).toEqual(original.trip);
  });
});
