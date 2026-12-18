import { execSync } from 'child_process';
import path from 'path';
import type { Locator, Page } from '@playwright/test';
import { testDatabaseUrl } from '../test-env';
import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { book, carrierAccepts, refs, tomorrow } from './trips.helpers';

/**
 * Fast booking in the assistant: with history, one message first ("Based on your previous shipments, would you like to
 * repeat one of these?": the latest shipment as a card, New shipment, a usual route under More options), then the mode
 * choice. A repeat is a new draft from a past shipment (never cancelled ones), with the next valid date at its usual time,
 * the contract and trucks checked again, and one summary that can be changed in place before Confirm. Every click or typed
 * value counts as one action; the counts are logged for the PR. Anita (Sunrise Foods) books, so the demo company keeps
 * its fixed shipments.
 */
const SHOTS = '../docs/assistant/screenshots/fast-booking';
const IST = (days = 0) => new Date(Date.now() + 5.5 * 3600_000 + days * 86400_000).toISOString().slice(0, 10);

const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const summary = (page: Page) => page.getByTestId('assistant-action-card').last();
const line = (page: Page, label: string) => summary(page).locator(`[data-testid="assistant-action-line"][data-label="${label}"]`);
const shot = (page: Page, name: string) => page.getByTestId('assistant-panel').screenshot({ path: `${SHOTS}/${name}.png` });

type Count = { n: number };
/** One user action: a click on a choice in the latest reply (or its More options list). */
async function choose(page: Page, label: string | RegExp, c: Count, where: Locator = lastReply(page)) {
  const chip = where.locator('[data-testid="assistant-chip"], [data-testid="assistant-list-option"]').filter({ hasText: label }).first();
  await expect(chip).toBeVisible();
  await expect(chip).toBeEnabled();
  await chip.click();
  c.n += 1;
}
async function openAndBook(page: Page, c: Count, user: { email: string; password: string } = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(page.getByTestId('assistant-panel')).toBeVisible();
  await choose(page, /^Book a shipment/, c);
}
/** The mode choice, then the one trip form with the suggested day kept (one tap: Continue). */
async function modeAndSchedule(page: Page, mode: 'Contract' | 'Broadcast', c: Count) {
  await expect(lastReply(page)).toContainText('How would you like to book your shipment?');
  await choose(page, new RegExp(`^${mode} Booking$`), c);
  const schedule = page.locator('[data-testid="assistant-group"][data-group="trip"]:not([aria-disabled="true"])');
  await expect(schedule.getByTestId('assistant-date')).not.toHaveValue('');
  await schedule.getByTestId('assistant-group-ok').click();
  c.n += 1;
}
async function confirm(page: Page, c: Count) {
  await summary(page).getByTestId('assistant-action-confirm').click();
  c.n += 1;
  await expect(summary(page)).toHaveAttribute('data-status', 'CONFIRMED');
  const text = (await summary(page).getByTestId('assistant-action-result').textContent()) ?? '';
  return /SH-\d+/.exec(text)![0];
}
/** Changes one summary line in the card (not counted: the tests call it out where it is part of a flow). */
async function changeLine(page: Page, key: string, fill: (editor: Locator) => Promise<void>) {
  await summary(page).locator(`[data-testid="summary-edit"][data-key="${key}"]`).click();
  const editor = summary(page).getByTestId('summary-editor');
  await expect(editor).toBeVisible();
  await fill(editor);
  await editor.getByTestId('summary-save').click();
}
async function tripOf(request: import('@playwright/test').APIRequestContext, number: string) {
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

/** A contract shipment accepted by Kaveri, with goods no other test uses: the newest template of Anita. */
async function pastContractShipment(request: import('@playwright/test').APIRequestContext) {
  const anita = await asUser(request, USERS.shipperHead);
  const r = await refs(anita);
  const material = `Zq bran oil ${uniq()}`;
  const trip = await book(anita, r, {
    sourcingMode: 'CONTRACT',
    carrierIds: [r.kaveri],
    materials: [{ name: material, packageQty: 20, packageUnit: 'Drums' }],
    weightTonnes: 16,
  });
  expect((await carrierAccepts(request, trip.number, r.kaveri)).status()).toBe(200);
  return { trip, material, r };
}

test.describe('Fast booking in the assistant', () => {
  test('repeat a previous shipment: 5 actions from the menu to a booked shipment; the original is unchanged', async ({ page, request }) => {
    const { trip: original, material } = await pastContractShipment(request);
    const before = await tripOf(request, original.number);
    const c: Count = { n: 0 };
    await openAndBook(page, c);
    await expect(lastReply(page)).toContainText('Based on your previous shipments, would you like to repeat one of these?');
    await shot(page, '01-repeat-or-new');
    // Compact card of the latest shipment: reference, route, booked date, carrier, truck, method and goods.
    const card = lastReply(page).locator('[data-testid="assistant-chip"]').filter({ hasText: original.number });
    await expect(card).toContainText('Chennai → Bengaluru');
    await expect(card).toContainText('32ft MXL');
    await expect(card).toContainText('Contract');
    await expect(card).toContainText(material);
    await expect(card).toContainText('Kaveri Roadlines');
    await expect(card).toContainText(/Booked \d+ \w{3}/);
    await shot(page, '02-repeat-cards');
    await choose(page, original.number, c);
    await modeAndSchedule(page, 'Contract', c);

    // One summary: the next valid date at the usual time (kept in the schedule block), the contract carrier again, the copied goods shown as the user confirmed them in the form.
    await expect(summary(page)).toBeVisible();
    await expect(lastReply(page)).toContainText("I'll offer it to Kaveri Roadlines again");
    await expect(line(page, 'Pickup')).toContainText('Ambattur DC');
    await expect(line(page, 'Material')).toContainText(`${material} (20 Drums)`);
    // The goods went through the one form and Continue: they are the user's answer now, not a suggestion. The truck is still assigned.
    await expect(line(page, 'Material').getByTestId('summary-suggested')).toHaveCount(0);
    await expect(line(page, 'Truck')).toContainText('32ft MXL');
    await expect(line(page, 'Carrier search')).toContainText('Kaveri Roadlines');
    await shot(page, '03-repeat-summary');
    const number = await confirm(page, c);
    expect(c.n).toBeLessThanOrEqual(5);
    console.log(`[actions] repeat (contract): ${c.n}`);
    await shot(page, '04-repeat-booked');

    const made = await tripOf(request, number);
    expect(made.number).not.toBe(original.number);
    expect(made.pickupDate.slice(0, 10) >= IST(0)).toBe(true);
    expect(made.materials[0]).toMatchObject({ name: material, packageQty: 20, packageUnit: 'Drums' });
    expect(made.sourcingMode).toBe('CONTRACT');
    // The template is never changed.
    expect(await tripOf(request, original.number)).toEqual(before);
  });

  test('typing in the repeat list searches every past shipment', async ({ page, request }) => {
    const { trip } = await pastContractShipment(request);
    const anita = await asUser(request, USERS.shipperHead);
    // Newer shipments push it out of the first cards.
    const r = await refs(anita);
    for (let i = 0; i < 3; i++) await book(anita, r, { materials: [{ name: `Filler ${uniq()}`, packageQty: 1, packageUnit: 'Bags' }] });
    const c: Count = { n: 0 };
    await openAndBook(page, c);
    await expect(lastReply(page)).toContainText('Based on your previous shipments');
    await page.getByRole('textbox', { name: /message/i }).fill('repeat a previous shipment');
    await page.keyboard.press('Enter');
    c.n += 1;
    await expect(lastReply(page)).toContainText('Which shipment should I repeat?');
    await page.getByRole('textbox', { name: /message/i }).fill(trip.number);
    await page.keyboard.press('Enter');
    await expect(lastReply(page)).toContainText(`for “${trip.number}”`);
    await choose(page, trip.number, c);
    await modeAndSchedule(page, 'Broadcast', c);
    await expect(summary(page)).toBeVisible();
    await expect(line(page, 'Carrier search')).toContainText(/quote/i);
  });

  test('a changed date rechecks the contract: a carrier without a rate on the new date is left out and asked again', async ({ page, request }) => {
    const { trip } = await pastContractShipment(request);
    const c: Count = { n: 0 };
    await openAndBook(page, c);
    await choose(page, trip.number, c);
    await modeAndSchedule(page, 'Contract', c);
    await expect(line(page, 'Carrier search')).toContainText('Kaveri Roadlines');

    // A past date is refused in the card, with the booking's own words.
    await changeLine(page, 'pickupDate', (e) => e.locator('input[type="date"]').fill(IST(-1)));
    await expect(summary(page).getByTestId('summary-error')).toHaveText('Pickup date must be today or within 60 days.');
    await shot(page, '05-past-date-refused');
    await summary(page).getByTestId('summary-cancel').click();

    // Kaveri's contract ends in 21 days (seed): 25 days ahead it has no rate, so it is said and left out.
    await changeLine(page, 'pickupDate', (e) => e.locator('input[type="date"]').fill(IST(25)));
    await expect(page.getByTestId('assistant-panel')).toContainText('Kaveri Roadlines has no rate for this route, truck and date');
    // The carrier that still has a rate is offered instead, and the user is told it can be changed on the card.
    await expect(lastReply(page)).toContainText("I'll offer it to NorthStar Logistics");
    await shot(page, '06-contract-rechecked');
    await expect(line(page, 'Carrier search')).toContainText('NorthStar Logistics');
    await expect(line(page, 'Carrier search')).not.toContainText('Kaveri');
    await expect(line(page, 'Pickup date')).toContainText(new RegExp(String(Number(IST(25).slice(8, 10)))));
  });

  test('edit the summary in place: a changed quantity and time update the same card, then Confirm books them', async ({ page, request }) => {
    const { trip } = await pastContractShipment(request);
    const c: Count = { n: 0 };
    await openAndBook(page, c);
    await choose(page, trip.number, c);
    await modeAndSchedule(page, 'Broadcast', c);
    const cards = page.getByTestId('assistant-action-card');
    await expect(cards).toHaveCount(1);

    await changeLine(page, 'material', async (e) => {
      await e.getByRole('spinbutton', { name: 'Packages' }).fill('35');
    });
    await expect(line(page, 'Material')).toContainText('(35 Drums)');
    // Changed by the user: no longer marked as suggested. Still one summary, in the same place.
    await expect(line(page, 'Material').getByTestId('summary-suggested')).toHaveCount(0);
    await expect(cards).toHaveCount(1);
    // A weight over the booking's limit is refused before anything is sent.
    await changeLine(page, 'weight', (e) => e.getByRole('spinbutton', { name: 'Weight' }).fill('75'));
    await expect(summary(page).getByTestId('summary-error')).toContainText('at most 60 tonnes');
    await summary(page).getByTestId('summary-cancel').click();
    await changeLine(page, 'reportingAt', (e) => e.locator('input[type="time"]').fill('15:00'));
    await expect(line(page, 'Reporting at')).toContainText('3:00 pm');
    // An optional detail is added from the card too.
    await summary(page).getByTestId('summary-add').selectOption('notes');
    await summary(page).getByTestId('summary-editor').getByRole('textbox').fill('Gate 2, call before arrival');
    await summary(page).getByTestId('summary-save').click();
    await expect(line(page, 'Notes')).toContainText('Gate 2');
    await shot(page, '07-summary-edited');
    const number = await confirm(page, c);
    const made = await tripOf(request, number);
    expect(made.materials[0]!.packageQty).toBe(35);
    expect(made.sourcingMode).toBe('BROADCAST');
    expect(made.reportingAt).toBeTruthy();
  });

  test('create a new shipment: what, where and when from the user’s habits, then one summary', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    await book(anita, await refs(anita));
    const c: Count = { n: 0 };
    await openAndBook(page, c);
    await choose(page, 'New shipment', c);
    await expect(lastReply(page)).toContainText('How would you like to book your shipment?');
    await choose(page, /^Broadcast Booking$/, c);
    // The one form: the user's recent places come first in the inputs, the next valid day at the usual time is already in, with its slot chosen.
    const form = page.locator('[data-testid="assistant-group"][data-group="trip"]:not([aria-disabled="true"])');
    await expect(form.getByTestId('assistant-route-pickup')).toBeVisible();
    const places = await form.locator('datalist').first().locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(places).toContain('Ambattur DC, Chennai');
    const day = await form.getByTestId('assistant-date').inputValue();
    expect(day >= IST(0)).toBe(true);
    await expect(form.locator('[data-testid="assistant-slot"][aria-pressed="true"]')).toHaveCount(1);
    await expect(lastReply(page)).toContainText('from your usual pickups');
    await shot(page, '09-new-trip-form');
    await form.getByTestId('assistant-route-pickup').fill('Ambattur DC, Chennai');
    await form.getByTestId('assistant-route-drop').fill('Hosur Plant, Bengaluru');
    // What: the usual goods are suggested in the goods input.
    const goodsList = await form.getByTestId('assistant-field-material').locator('xpath=following-sibling::datalist/option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    const goodsName = goodsList[0] ?? 'Wheat atta';
    await form.getByTestId('assistant-field-material').fill(goodsName);
    await form.getByTestId('assistant-field-packageQty').fill('10');
    await form.getByTestId('assistant-field-packageUnit').selectOption('Cartons');
    await form.getByTestId('assistant-field-weight').fill('14');
    c.n += 6;
    await form.getByTestId('assistant-group-ok').click();
    c.n += 1;
    await expect(summary(page)).toBeVisible();
    await expect(line(page, 'Material')).toContainText(goodsName);
    await expect(line(page, 'Pickup')).toContainText('Ambattur DC');
    await shot(page, '11-new-summary');
    const number = await confirm(page, c);
    console.log(`[actions] new shipment (broadcast): ${c.n}`);
    const made = await tripOf(request, number);
    expect(made.pickupDate.slice(0, 10) >= IST(0)).toBe(true);
  });
});

const backend = path.join(__dirname, '..', '..', 'backend');
/** Runs a few lines against the test database with the Prisma client. */
const db = (code: string) =>
  execSync(`node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code}})().finally(()=>p.$disconnect())"`, {
    cwd: backend,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString();

test.describe('Fast booking without history', () => {
  test('a new shipper gets the simple flow: no repeat question and no empty suggestions, in the chat and on the page', async ({ page, request }) => {
    const tag = uniq();
    const email = `fresh-${tag}@freshco.test`;
    // A shipper company with no shipments; the password is the seed shipper's (Shipper@123).
    db(
      `const m=await p.user.findUnique({where:{email:'${USERS.otherShipper.email}'}});` +
        `const co=await p.company.create({data:{name:'Fresh Co ${tag}',type:'SHIPPER'}});` +
        `await p.user.create({data:{name:'Farah N',email:'${email}',role:'LOGISTICS_HEAD',companyId:co.id,passwordHash:m.passwordHash,isActive:true}});`,
    );
    const fresh = { email, password: USERS.otherShipper.password };
    const api = await asUser(request, fresh);
    for (const [name, city] of [['Fresh Plant', 'Madurai'], ['Fresh DC', 'Trichy']])
      expect((await api.post('/addresses', { name, city, line1: 'Test road', kind: 'BOTH' })).status()).toBe(201);
    expect(((await (await api.get('/bookings/recent')).json()) as { recent: unknown[] }).recent).toEqual([]);

    const c: Count = { n: 0 };
    await openAndBook(page, c, fresh);
    // Straight to the mode choice: no Repeat/New question and no suggestion step.
    await expect(lastReply(page)).toContainText('How would you like to book your shipment?');
    await expect(page.getByTestId('assistant-panel')).not.toContainText('Based on your previous shipments');
    await choose(page, /^Broadcast Booking$/, c);
    await expect(lastReply(page)).toContainText('Tell me about your shipment: where it goes');
    const places = await lastReply(page).locator('datalist').first().locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(places).toEqual(expect.arrayContaining(['Fresh Plant, Madurai', 'Fresh DC, Trichy']));
    await shot(page, '12-no-history');

    await page.goto('/shipments/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    await expect(page.getByText('Your recent shipments will appear here')).toBeVisible();
    await expect(page.getByTestId('usual-picks')).toHaveCount(0);
    await expect(page.getByTestId('repeat-search')).toHaveCount(0);
  });
});

test.describe('Book a shipment page: same templates and rules', () => {
  test('repeat cards with search; a repeat suggests the next valid date and keeps the quantities', async ({ page, request }) => {
    const { trip, material } = await pastContractShipment(request);
    await loginUi(page, USERS.shipperHead, '/shipments/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    await page.getByTestId('repeat-search').fill(trip.number);
    const card = page.locator(`[data-testid="repeat-card"][data-number="${trip.number}"]`);
    await expect(card).toContainText('Kaveri Roadlines');
    await expect(card).toContainText('Contract');
    await card.click();
    await expect(page.getByTestId('repeat-filled')).toContainText(`Filled from ${trip.number}`);
    await page.getByRole('radio', { name: /^Broadcast/ }).check();
    const day = await page.getByLabel(/^Pickup date( \*)?$/).inputValue();
    expect(day >= IST(0)).toBe(true);
    expect(day <= tomorrow()).toBe(true);
    await expect(page.getByLabel(/^Material name/).first()).toHaveValue(material);
    await expect(page.getByLabel(/^Qty/).first()).toHaveValue('20');
    await expect(page.getByTestId('usual-picks')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/13-page-repeat.png` });
  });
});
