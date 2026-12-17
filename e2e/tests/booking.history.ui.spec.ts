import { execSync } from 'child_process';
import path from 'path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { testDatabaseUrl } from '../test-env';
import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { book, carrierAccepts, refs } from './trips.helpers';

/**
 * History-based booking with few clicks. With history, Book a shipment opens with suggestions from real past shipments
 * (most booked, last booked, usual route, new); without, Contract Booking and Broadcast Booking straight away. Pickup
 * and drop are one step, the date and a free slot are one step, the goods and total weight are one step, and the one
 * summary can be changed in place before Confirm. Every click on a choice, a slot or Continue is one action.
 */
const SHOTS = '../docs/assistant/screenshots/history-booking';
const IST = (days = 0) => new Date(Date.now() + 5.5 * 3600_000 + days * 86400_000).toISOString().slice(0, 10);

const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const chips = (page: Page) => lastReply(page).getByTestId('assistant-chip');
const step = (page: Page, key: string) => page.locator(`[data-testid="booking-step"][data-step="${key}"]`);
const summary = (page: Page) => page.getByTestId('assistant-action-card').last();
const line = (page: Page, label: string) => summary(page).locator(`[data-testid="assistant-action-line"][data-label="${label}"]`);
const shot = (page: Page, name: string) => page.getByTestId('assistant-panel').screenshot({ path: `${SHOTS}/${name}.png` });

type Count = { n: number };
async function choose(page: Page, label: string | RegExp, c: Count) {
  const chip = chips(page).filter({ hasText: label }).first();
  await expect(chip).toBeEnabled();
  await chip.click();
  c.n += 1;
}
async function openBook(page: Page, c: Count, user: { email: string; password: string } = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(page.getByTestId('assistant-panel')).toBeVisible();
  await replies(page).first().getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ }).click();
  c.n += 1;
}
/** The first free slot of the step's day (one action). */
async function firstSlot(page: Page, c: Count): Promise<string> {
  const slot = step(page, 'when').locator('[data-testid="slot"][data-available="true"]').first();
  await expect(slot).toBeVisible();
  const time = (await slot.getAttribute('data-time'))!;
  await slot.click();
  c.n += 1;
  return time;
}
async function confirm(page: Page, c: Count) {
  await summary(page).getByTestId('assistant-action-confirm').click();
  c.n += 1;
  await expect(summary(page)).toHaveAttribute('data-status', 'CONFIRMED');
  return /SH-\d+/.exec((await summary(page).getByTestId('assistant-action-result').textContent()) ?? '')![0];
}
async function tripOf(request: APIRequestContext, number: string) {
  const anita = await asUser(request, USERS.shipperHead);
  const list = (await (await anita.get(`/trips?q=${number}`)).json()) as { trips: { id: string; number: string }[] };
  const id = list.trips.find((t) => t.number === number)!.id;
  return (await (await anita.get(`/trips/${id}`)).json()).trip as {
    number: string;
    pickupDate: string;
    reportingAt: string;
    truckType: string;
    sourcingMode: string;
    materials: { name: string; packageQty: number; packageUnit: string }[];
    weightTonnes: number;
  };
}
/** A contract shipment of its own kind (unique goods), accepted by Kaveri; `times` shipments of that kind. */
async function history(request: APIRequestContext, times: number, label = 'Rice bran oil') {
  const anita = await asUser(request, USERS.shipperHead);
  const r = await refs(anita);
  const material = `${label} ${uniq()}`;
  let trip = null as Awaited<ReturnType<typeof book>> | null;
  for (let i = 0; i < times; i++) {
    trip = await book(anita, r, { sourcingMode: 'CONTRACT', carrierIds: [r.kaveri], materials: [{ name: material, packageQty: 20, packageUnit: 'Drums' }], weightTonnes: 16 });
    expect((await carrierAccepts(request, trip.number, r.kaveri)).status()).toBe(200);
  }
  return { trip: trip!, material, r, anita };
}

test.describe('Booking from history in the chat', () => {
  test('suggestions from real past shipments: most booked first; a repeat books in 4 actions; the original is unchanged', async ({ page, request }) => {
    // One more than the current most booked kind, so this one is the most booked whatever other tests booked.
    const seen = (await (await (await asUser(request, USERS.shipperHead)).get('/bookings/recent?limit=50')).json()) as { recent: { times?: number }[] };
    const times = Math.max(1, ...seen.recent.map((t) => t.times ?? 1)) + 1;
    const top = await history(request, times, 'Rice bran oil');
    const last = await history(request, 1, 'Coconut oil');
    // A cancelled shipment is never suggested.
    const gone = await history(request, 1, 'Cancelled cargo');
    expect((await gone.anita.post(`/trips/${gone.trip.id}/cancel`, { reason: 'ORDER_CANCELLED' })).status()).toBe(200);
    const before = await tripOf(request, top.trip.number);

    const c: Count = { n: 0 };
    await openBook(page, c);
    await expect(lastReply(page)).toContainText('Welcome back! Based on your previous shipments, here are some options.');
    await expect(lastReply(page)).not.toContainText('How would you like to book');
    // Four choices show: most booked, last booked, usual route and a new shipment.
    const shown = chips(page);
    await expect(shown.nth(0)).toContainText(top.trip.number);
    await expect(shown.nth(0)).toContainText(`Most booked · ${times}×`);
    await expect(shown.nth(0)).toContainText(/32ft MXL.*Contract.*Rice bran oil/);
    await expect(shown.nth(1)).toContainText(last.trip.number);
    await expect(shown.nth(1)).toContainText('Last booked');
    await expect(shown.nth(2)).toContainText('Usual route:');
    await expect(shown.nth(3)).toContainText('Create a new shipment');
    await expect(page.getByTestId('assistant-panel')).not.toContainText(gone.material);
    await shot(page, '01-welcome-suggestions');

    await shown.nth(0).click();
    c.n += 1;
    // The method, route, truck and goods come from that shipment; the new date and slot are chosen in one step.
    await expect(lastReply(page)).toContainText(`a new booking like ${top.trip.number}`);
    await expect(step(page, 'when')).toBeVisible();
    await expect(step(page, 'when').getByTestId('slot').first()).toBeVisible();
    await shot(page, '02-repeat-date-and-slot');
    const time = await firstSlot(page, c);

    await expect(summary(page)).toBeVisible();
    await expect(line(page, 'Pickup')).toContainText('Ambattur DC');
    await expect(line(page, 'Drop')).toContainText('Hosur Plant');
    await expect(line(page, 'Material')).toContainText(`${top.material} (20 Drums)`);
    await expect(line(page, 'Material').getByTestId('summary-suggested')).toBeVisible();
    await expect(line(page, 'Weight').getByTestId('summary-suggested')).toBeVisible();
    await expect(line(page, 'Carrier search')).toContainText('Kaveri Roadlines');
    await expect(lastReply(page)).toContainText(`is from ${top.trip.number}; please check it before you confirm`);
    await shot(page, '03-repeat-summary');
    const number = await confirm(page, c);
    console.log(`[actions] repeat from a suggestion: ${c.n}`);
    expect(c.n).toBeLessThanOrEqual(4);

    const made = await tripOf(request, number);
    expect(made.reportingAt).toBeTruthy();
    expect(made.sourcingMode).toBe('CONTRACT');
    expect(made.materials[0]).toMatchObject({ name: top.material, packageQty: 20, packageUnit: 'Drums' });
    expect(new Date(made.reportingAt).toISOString()).toBe(new Date(`${made.pickupDate.slice(0, 10)}T${time}:00+05:30`).toISOString());
    expect(await tripOf(request, top.trip.number)).toEqual(before);
  });

  test('a new shipment: method, pickup and drop together, date and slot together, goods with total weight; edits keep the rest; one booking on a double Confirm', async ({ page, request }) => {
    await history(request, 1);
    const material = `Glass bottles ${uniq()}`;
    const c: Count = { n: 0 };
    await openBook(page, c);
    await choose(page, 'Create a new shipment', c);
    await expect(lastReply(page)).toContainText('How would you like to book this shipment?');
    await choose(page, 'Broadcast Booking', c);

    // Pickup and drop in one card, searchable; a mistake is caught in the card.
    const route = step(page, 'route');
    await expect(route.getByTestId('step-pickup')).toBeVisible();
    await expect(route.getByTestId('step-drop')).toBeVisible();
    await route.getByTestId('step-pickup').fill('Hosur Plant, Bengaluru');
    await route.getByTestId('step-drop').fill('Hosur Plant, Bengaluru');
    await route.getByTestId('step-continue').click();
    await expect(route.getByTestId('step-error')).toContainText('Drop must differ from pickup.');
    await route.getByTestId('step-pickup').fill('Ambattur DC, Chennai');
    await shot(page, '04-new-pickup-and-drop');
    await route.getByTestId('step-continue').click();
    c.n += 3;

    // Date and slot together: another day reloads the slots.
    const when = step(page, 'when');
    await expect(when).toBeVisible();
    await when.locator(`[data-testid="slot-day"][data-date="${IST(2)}"]`).click();
    await expect(when.locator(`[data-testid="slot-day"][data-date="${IST(2)}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(when.getByTestId('slot').first()).toHaveAttribute('data-time', '08:00');
    await shot(page, '05-new-date-and-slot');
    await when.locator('[data-testid="slot"][data-time="10:00"]').click();
    c.n += 2;

    // The truck for the route (the availability was read for this route).
    await expect(lastReply(page)).toContainText(/run Chennai → Bengaluru|What type of truck/);
    if (/What type of truck/.test((await lastReply(page).textContent()) ?? '')) await choose(page, '32ft MXL', c);

    // Goods and total weight in one card; a zero weight is refused.
    const goods = step(page, 'goods');
    await expect(goods).toBeVisible();
    await expect(goods).toContainText('Total shipment weight');
    await goods.getByTestId('step-material').fill(material);
    await goods.getByTestId('step-qty').fill('40');
    await goods.getByTestId('step-unit').selectOption('Cartons');
    await goods.getByTestId('step-weight').fill('0');
    await goods.getByTestId('step-weight-unit').selectOption('tonnes');
    await goods.getByTestId('step-continue').click();
    await expect(goods.getByTestId('step-error')).toContainText('Weight must be more than zero.');
    await goods.getByTestId('step-weight').fill('12');
    await shot(page, '06-new-goods-and-weight');
    await goods.getByTestId('step-continue').click();
    c.n += 1;

    await expect(summary(page)).toBeVisible();
    await expect(line(page, 'Pickup')).toContainText('Ambattur DC');
    await expect(line(page, 'Material')).toContainText(`${material} (40 Cartons)`);
    // Change the weight in the summary: the same card updates, nothing else is asked again.
    await summary(page).locator('[data-testid="summary-edit"][data-key="weight"]').click();
    const editor = summary(page).getByTestId('summary-editor');
    await editor.getByLabel('Weight', { exact: true }).fill('11');
    await editor.getByTestId('summary-save').click();
    await expect(line(page, 'Weight')).toContainText('11');
    await expect(line(page, 'Pickup')).toContainText('Ambattur DC');
    await shot(page, '07-new-summary');

    // A double click books once.
    await summary(page).getByTestId('assistant-action-confirm').dblclick();
    c.n += 1;
    await expect(summary(page)).toHaveAttribute('data-status', 'CONFIRMED');
    console.log(`[actions] new shipment with typing: ${c.n}`);
    const anita = await asUser(request, USERS.shipperHead);
    const found = (await (await anita.get(`/trips?q=${encodeURIComponent(material)}`)).json()).trips as { number: string }[];
    expect(found).toHaveLength(1);
    const made = await tripOf(request, found[0]!.number);
    expect(made.sourcingMode).toBe('BROADCAST');
    expect(made.pickupDate.slice(0, 10)).toBe(IST(2));
  });

  test('a familiar new shipment from the usual route: usual goods in one tap, the weight to check', async ({ page, request }) => {
    await history(request, 3, 'Usual cargo');
    const c: Count = { n: 0 };
    await openBook(page, c);
    await choose(page, /^Usual route: Ambattur DC → Hosur Plant/, c);
    await expect(lastReply(page)).toContainText('How would you like to book this shipment?');
    await choose(page, 'Broadcast Booking', c);
    // Pickup and drop are already there: straight to the date and slot.
    await expect(step(page, 'route')).toHaveCount(0);
    await firstSlot(page, c);
    if (/What type of truck/.test((await lastReply(page).textContent()) ?? '')) await choose(page, '32ft MXL', c);
    const goods = step(page, 'goods');
    await expect(goods).toBeVisible();
    // The usual goods are offered as chips (most frequent first); one tap fills goods, packages and weight.
    const preset = goods.getByTestId('step-preset').first();
    const goodsName = ((await preset.textContent()) ?? '').split(' · ')[0]!.trim();
    await preset.click();
    c.n += 1;
    await expect(goods.getByTestId('step-material')).toHaveValue(goodsName);
    await expect(goods.getByTestId('step-weight')).not.toHaveValue('');
    await goods.getByTestId('step-continue').click();
    c.n += 1;
    await expect(summary(page)).toBeVisible();
    await expect(line(page, 'Material')).toContainText(goodsName);
    await confirm(page, c);
    console.log(`[actions] familiar new shipment (usual route, broadcast): ${c.n}`);
    expect(c.n).toBeLessThanOrEqual(8);
  });
});

const backend = path.join(__dirname, '..', '..', 'backend');
const db = (code: string) =>
  execSync(`node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code}})().finally(()=>p.$disconnect())"`, {
    cwd: backend,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString();

test.describe('Booking without history', () => {
  test('Contract Booking and Broadcast Booking straight away; pickup and drop in one step; slots without saved hours say so', async ({ page, request }) => {
    const tag = uniq();
    const email = `fresh-${tag}@freshco.test`;
    db(
      `const m=await p.user.findUnique({where:{email:'${USERS.otherShipper.email}'}});` +
        `const co=await p.company.create({data:{name:'Fresh Co ${tag}',type:'SHIPPER'}});` +
        `await p.user.create({data:{name:'Farah N',email:'${email}',role:'LOGISTICS_HEAD',companyId:co.id,passwordHash:m.passwordHash,isActive:true}});`,
    );
    const fresh = { email, password: USERS.otherShipper.password };
    const api = await asUser(request, fresh);
    for (const [name, city] of [['Fresh Plant', 'Madurai'], ['Fresh DC', 'Trichy']])
      expect((await api.post('/addresses', { name, city, line1: 'Test road', kind: 'BOTH' })).status()).toBe(201);

    const c: Count = { n: 0 };
    await openBook(page, c, fresh);
    await expect(lastReply(page)).toContainText('How would you like to book your shipment?');
    await expect(chips(page).nth(0)).toContainText('Contract Booking');
    await expect(chips(page).nth(1)).toContainText('Broadcast Booking');
    await expect(page.getByTestId('assistant-panel')).not.toContainText('Based on your previous shipments');
    await shot(page, '08-no-history-method');
    await choose(page, 'Broadcast Booking', c);
    const route = step(page, 'route');
    await route.getByTestId('step-pickup').fill('Fresh Plant, Madurai');
    await route.getByTestId('step-drop').fill('Fresh DC, Trichy');
    await route.getByTestId('step-continue').click();
    await expect(step(page, 'when')).toBeVisible();
    await expect(step(page, 'when').getByTestId('slot-hours-unknown')).toContainText("Working hours aren't saved for Fresh Plant");
  });
});

test.describe('Book a shipment page: slots and history', () => {
  test('free slots from the working hours; a full day offers the next free one; most booked first; total weight', async ({ page, request }) => {
    const { r, anita } = await history(request, 2, 'Page oil');
    const bay = (await (await anita.post('/addresses', { name: `Bay DC ${uniq()}`, city: 'Chennai', line1: 'Bay road', kind: 'PICKUP', hours: '09:00-10:00', slotCapacity: 1 })).json()).address as {
      id: string;
      name: string;
    };
    const made = await anita.post('/bookings', {
      pickupAddressId: bay.id,
      dropAddressId: r.hosur,
      pickupDate: IST(1),
      reportingAt: `${IST(1)}T09:00`,
      truckType: '32ft MXL',
      materials: [{ name: 'Slot filler', packageQty: 5, packageUnit: 'Cartons' }],
      weightTonnes: 10,
    });
    expect(made.status()).toBe(201);

    await loginUi(page, USERS.shipperHead, '/shipments/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    await expect(page.getByTestId('repeat-tag').first()).toContainText('Most booked');
    await page.getByRole('radio', { name: /^Broadcast Booking/ }).check();
    await page.locator('#booking-pickup').selectOption(bay.id);
    await page.locator('#booking-drop').selectOption(r.hosur);
    await page.getByRole('radio', { name: /^32 ?ft MXL/ }).first().check();
    await expect(page.getByText('Total shipment weight')).toBeVisible();
    await page.locator('#booking-date').fill(IST(1));
    const slots = page.getByTestId('booking-slots');
    await expect(slots.getByTestId('slot')).toHaveCount(1);
    await expect(slots.getByTestId('slot').first()).toBeDisabled();
    await expect(slots.getByTestId('slot').first()).toContainText('Full');
    await expect(slots.getByTestId('slot-none')).toContainText('Every slot at');
    await page.screenshot({ path: `${SHOTS}/09-page-full-slot.png`, fullPage: false });
    await slots.getByTestId('slot-alternative').first().click();
    await expect(page.locator('#booking-date')).toHaveValue(IST(2));
    await expect(page.getByLabel('Reporting time')).toHaveValue(`${IST(2)}T09:00`);
  });
});
