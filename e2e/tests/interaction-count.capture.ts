import fs from 'fs';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { awardedTrip, book, bookMode, deliveredTrip, integration, refs, shipperHead } from './trips.helpers';
import { readyTrip } from './lr.helpers';
import { field, truckSuggestion } from './booking.form.helpers';

/**
 * Interactions per task, measured. Each task starts on a signed-in Home page (task 8: on the filtered list)
 * and ends when the end state is asserted.
 *   COUNTS_OUT=/tmp/counts.json ROUTE=before|after npx playwright test --project=capture interaction-count.capture.ts
 * Counting: click = 1; dropdown choice = 2 clicks; typed field = 1 click + 1 field; browser Back = 1 click;
 * a key press is counted separately; page load = the main frame's URL path changes.
 */
const OUT = process.env.COUNTS_OUT ?? '/tmp/counts.json';
const ROUTE = process.env.ROUTE === 'after' ? 'after' : 'before';

class Counter {
  clicks = 0;
  fields = 0;
  keys = 0;
  loads = 0;
  notes: string[] = [];
  private path = '';
  private on = false;
  constructor(private page: Page) {
    page.on('framenavigated', (f) => {
      if (f !== page.mainFrame()) return;
      const next = new URL(f.url()).pathname;
      if (this.on && next !== this.path) this.loads++;
      this.path = next;
    });
  }
  start() {
    this.path = new URL(this.page.url()).pathname;
    this.on = true;
  }
  async click(l: Locator) {
    await l.click();
    this.clicks++;
  }
  async pick(l: Locator, value: string | { label: string }) {
    await l.selectOption(value);
    this.clicks += 2;
  }
  async type(l: Locator, text: string) {
    await l.fill(text);
    this.clicks++;
    this.fields++;
  }
  async key(k: string) {
    await this.page.keyboard.press(k);
    this.keys++;
  }
  async back() {
    await this.page.goBack();
    this.clicks++;
  }
}

type User = { email: string; password: string };
type Route<C> = (c: Counter, page: Page, ctx: C) => Promise<void>;
type Task<C> = {
  id: string;
  name: string;
  user: User;
  /** Data made through the API; not counted. */
  setup: (request: APIRequestContext) => Promise<C>;
  /** Where the task starts, if not Home. */
  startAt?: (ctx: C) => string;
  before: Route<C>;
  /** The new UI's shorter route. */
  after?: Route<C> | 'same';
};

function task<C>(t: Task<C>) {
  test(`${t.id} ${t.name}`, async ({ page, request }) => {
    test.setTimeout(240_000);
    const route = ROUTE !== 'after' ? t.before : t.after === 'same' ? t.before : t.after;
    test.skip(!route, 'no "after" route written yet');
    const ctx = await t.setup(request);
    await loginUi(page, t.user);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good /, { timeout: 60_000 });
    if (t.startAt) await page.goto(t.startAt(ctx));
    await page.waitForLoadState('networkidle');
    const c = new Counter(page);
    c.start();
    await route!(c, page, ctx);
    const all = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
    all[ROUTE] ??= {};
    all[ROUTE][t.id] = { task: t.name, clicks: c.clicks, fields: c.fields, keys: c.keys, pageLoads: c.loads, notes: c.notes };
    fs.writeFileSync(OUT, JSON.stringify(all, null, 2));
  });
}

const h1 = (page: Page, name: string | RegExp) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 60_000 });
const detail = (page: Page, number: string) => expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(number, { timeout: 60_000 });
const status = async (request: APIRequestContext, id: string) => (await (await (await shipperHead(request)).get(`/trips/${id}`)).json()).trip.status as string;
const anitaSetup = async (request: APIRequestContext) => {
  const anita = await shipperHead(request);
  return { anita, r: await refs(anita) };
};
/** A row of Home's "Needs your action" list, if the thing is among the five shown. */
async function homeRow(c: Counter, page: Page, text: string) {
  await expect(page.getByRole('heading', { name: 'Needs your action' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const row = page.getByRole('main').getByRole('listitem').filter({ hasText: text });
  const n = await row.count();
  c.notes.push(n ? `on Home: ${(await row.first().innerText()).replace(/\s+/g, ' ')}` : 'not in Home "Needs your action" top 5');
  return n ? row.first() : null;
}

task({
  id: '01',
  name: 'shipper: open a shipment by number (header search)',
  user: USERS.shipperHead,
  setup: async (request) => {
    const { anita, r } = await anitaSetup(request);
    return book(anita, r);
  },
  before: async (c, page, trip) => {
    await c.type(page.getByRole('textbox', { name: 'Search all shipments' }), trip.number);
    await c.key('Enter');
    await c.click(page.getByRole('table', { name: 'Shipments' }).getByRole('link', { name: trip.number }));
    await detail(page, trip.number);
  },
  after: async (c, page, trip) => {
    await c.type(page.getByRole('textbox', { name: 'Search all shipments' }), trip.number);
    // The header search now lists the matching shipment: one click opens it, with no list page in between.
    await c.click(page.getByRole('listbox', { name: 'Quick results' }).getByRole('option').filter({ hasText: trip.number }));
    await detail(page, trip.number);
  },
});

task({
  id: '02',
  name: 'shipper: repeat an older shipment to a filled booking form',
  user: USERS.shipperHead,
  setup: async (request) => {
    const { anita, r } = await anitaSetup(request);
    const older = await book(anita, r, { materials: [{ name: 'Old goods for repeat', packageQty: 7, packageUnit: 'Cartons' }], weightTonnes: 12 });
    await book(anita, r, { materials: [{ name: 'Newer goods', packageQty: 9, packageUnit: 'Cartons' }] });
    return older;
  },
  before: async (c, page, older) => {
    await c.click(page.getByRole('main').getByRole('link', { name: 'Book a shipment' }));
    const card = page.locator(`[data-testid="repeat-card"][data-number="${older.number}"]`);
    await expect(page.getByTestId('repeat-card').first()).toBeVisible({ timeout: 60_000 });
    if (!(await card.count())) {
      await c.type(page.getByTestId('repeat-search'), older.number);
      c.notes.push('not among the cards shown: searched');
    }
    await c.click(card);
    await expect(page.getByTestId('repeat-filled')).toContainText(older.number);
    await expect(page.getByTestId('filled-note')).toBeVisible();
  },
  after: 'same',
});

task({
  id: '03',
  name: 'shipper: book a Contract shipment from an empty form',
  user: USERS.shipperHead,
  setup: async () => null,
  before: async (c, page) => {
    await c.click(page.getByRole('main').getByRole('link', { name: 'Book a shipment' }).first());
    const method = page.getByRole('radio', { name: /^Contract/ });
    await expect(method).not.toBeChecked({ timeout: 60_000 });
    await c.click(method);
    await expect(field(page, 'Pickup')).toHaveValue('');
    await c.pick(field(page, 'Pickup'), { label: 'Ambattur DC, Chennai' });
    await c.pick(field(page, 'Delivery'), { label: 'Hosur Plant, Bengaluru' });
    await c.click(truckSuggestion(page, '32ft MXL'));
    await c.type(field(page, 'Total weight (declared)'), '14');
    await c.click(page.getByRole('group', { name: 'Reporting time on the pickup date' }).getByRole('button', { name: '09:00' }));
    await c.type(field(page, 'Material name'), 'Biscuits (packed cartons)');
    await c.type(field(page, 'Qty'), '10');
    await c.pick(page.getByLabel(/^Unit/).first(), 'Cartons');
    await c.click(page.getByTestId('finalize-carrier').first().locator('input'));
    await c.click(page.getByRole('button', { name: 'Review and confirm' }));
    await c.click(page.getByRole('button', { name: 'Confirm and offer the shipment' }));
    await expect(page).toHaveURL(/\/shipments\/(?!new)[a-z0-9]+$/, { timeout: 60_000 });
    await expect(page.getByRole('heading', { name: /Offered to 1 carrier/ })).toBeVisible();
  },
  after: async (c, page, _ctx) => {
    await c.click(page.getByRole('main').getByRole('link', { name: 'Book a shipment' }).first());
    const method = page.getByRole('radio', { name: /^Contract/ });
    await expect(method).not.toBeChecked({ timeout: 60_000 });
    await c.click(method);
    await expect(field(page, 'Pickup')).toHaveValue('');
    // Searchable pickers: open, choose (2 clicks, as a dropdown).
    await c.click(field(page, 'Pickup'));
    await c.click(page.getByRole('option', { name: 'Ambattur DC, Chennai', exact: true }));
    // The delivery list opens by itself once the pickup is chosen.
    await c.click(page.getByRole('option', { name: 'Hosur Plant, Bengaluru', exact: true }));
    await c.click(truckSuggestion(page, '32ft MXL'));
    await c.type(field(page, 'Total weight (declared)'), '14');
    await c.click(page.getByRole('group', { name: 'Reporting time on the pickup date' }).getByRole('button', { name: '09:00' }));
    await c.type(field(page, 'Material name'), 'Biscuits (packed cartons)');
    await c.type(field(page, 'Qty'), '10');
    await c.pick(page.getByLabel(/^Unit/).first(), 'Cartons');
    await c.click(page.getByTestId('finalize-carrier').first().locator('input'));
    await c.click(page.getByRole('button', { name: 'Review and confirm' }));
    await c.click(page.getByRole('button', { name: 'Confirm and offer the shipment' }));
    await expect(page).toHaveURL(/\/shipments\/(?!new)[a-z0-9]+$/, { timeout: 60_000 });
    await expect(page.getByRole('heading', { name: /Offered to 1 carrier/ })).toBeVisible();
  },
});

task({
  id: '03b',
  name: 'shipper: same booking using the "Your usual" route and goods pills (needs history)',
  user: USERS.shipperHead,
  setup: async (request) => {
    const { anita, r } = await anitaSetup(request);
    for (let i = 0; i < 2; i++) await book(anita, r);
  },
  before: async (c, page) => {
    await c.click(page.getByRole('main').getByRole('link', { name: 'Book a shipment' }));
    const method = page.getByRole('radio', { name: /^Contract/ });
    await expect(method).not.toBeChecked({ timeout: 60_000 });
    await c.click(method);
    await c.click(page.getByTestId('usual-route').filter({ hasText: 'Ambattur DC → Hosur Plant' }));
    await c.click(page.getByTestId('usual-goods').filter({ hasText: 'Biscuits' }).first());
    await expect(field(page, 'Total weight (declared)')).not.toHaveValue('');
    if (!(await truckSuggestion(page, '32ft MXL').getByRole('radio').or(truckSuggestion(page, '32ft MXL')).first().isChecked().catch(() => false))) {
      await c.click(truckSuggestion(page, '32ft MXL'));
    } else c.notes.push('usual truck already chosen');
    await c.click(page.getByRole('group', { name: 'Reporting time on the pickup date' }).getByRole('button', { name: '09:00' }));
    await c.click(page.getByTestId('finalize-carrier').first().locator('input'));
    await c.click(page.getByRole('button', { name: 'Review and confirm' }));
    await c.click(page.getByRole('button', { name: 'Confirm and offer the shipment' }));
    await expect(page).toHaveURL(/\/shipments\/(?!new)[a-z0-9]+$/, { timeout: 60_000 });
    await expect(page.getByRole('heading', { name: /Offered to 1 carrier/ })).toBeVisible();
  },
  after: async (c, page) => {
    await c.click(page.getByRole('main').getByRole('link', { name: 'Book a shipment' }));
    const method = page.getByRole('radio', { name: /^Contract/ });
    await expect(method).not.toBeChecked({ timeout: 60_000 });
    await c.click(method);
    await c.click(page.getByTestId('usual-route').filter({ hasText: 'Ambattur DC → Hosur Plant' }));
    await c.click(page.getByTestId('usual-goods').filter({ hasText: 'Biscuits' }).first());
    await expect(field(page, 'Total weight (declared)')).not.toHaveValue('');
    if (!(await truckSuggestion(page, '32ft MXL').getByRole('radio').or(truckSuggestion(page, '32ft MXL')).first().isChecked().catch(() => false))) {
      await c.click(truckSuggestion(page, '32ft MXL'));
    } else c.notes.push('usual truck already chosen');
    // The time used last on this route is already in the field.
    await expect(field(page, 'Reporting time')).toHaveValue(/T09:00$/);
    await c.click(page.getByTestId('finalize-carrier').first().locator('input'));
    await c.click(page.getByRole('button', { name: 'Review and confirm' }));
    await c.click(page.getByRole('button', { name: 'Confirm and offer the shipment' }));
    await expect(page).toHaveURL(/\/shipments\/(?!new)[a-z0-9]+$/, { timeout: 60_000 });
    await expect(page.getByRole('heading', { name: /Offered to 1 carrier/ })).toBeVisible();
  },
});

task({
  id: '04',
  name: 'shipper: approve 3 waiting approvals (demoHead)',
  user: USERS.demoHead,
  setup: async (request) => {
    const head = await asUser(request, USERS.demoHead);
    const list = (await (await head.get('/approvals')).json()).approvals as { ref: string }[];
    expect(list).toHaveLength(3);
    return { head, refs: list.map((a) => a.ref) };
  },
  before: async (c, page, { head, refs: waiting }) => {
    await expect(page.getByRole('heading', { name: 'Needs your action' })).toBeVisible();
    const left = async () => ((await (await head.get('/approvals')).json()).approvals as unknown[]).length;
    const home = page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Approve' }) });
    const onHome = await home.count();
    c.notes.push(`${onHome} of ${waiting.length} approvable from Home`);
    const buttons = async () => {
      for (let n = waiting.length; n > 0; n--) {
        const b = page.getByRole('main').getByRole('button', { name: 'Approve' }).and(page.locator(':enabled')).first();
        await c.click(b);
        await expect.poll(left).toBe(n - 1);
        await page.waitForLoadState('networkidle');
      }
    };
    if (onHome < waiting.length) await c.click(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /Approvals/ }));
    await buttons();
  },
  after: 'same',
});

task({
  id: '05',
  name: 'shipper: award the best quote of a Broadcast shipment',
  user: USERS.shipperHead,
  setup: async (request) => {
    const { anita, r } = await anitaSetup(request);
    const trip = await bookMode(anita, r, 'BROADCAST');
    for (const u of [USERS.carrier, USERS.otherCarrier]) expect((await (await asUser(request, u)).post(`/carrier/loads/${trip.id}/accept`)).status()).toBe(200);
    return trip;
  },
  before: async (c, page, trip) => {
    const row = await homeRow(c, page, trip.number);
    if (row) await c.click(row.getByRole('link', { name: 'Compare & award' }));
    else {
      await c.click(page.getByRole('link', { name: /to award/i }));
      await c.click(page.getByRole('table', { name: 'Shipments' }).getByRole('link', { name: trip.number }));
    }
    const best = page.getByRole('table', { name: 'Quotes' }).getByRole('row').filter({ hasText: 'Kaveri Roadlines' }); // the lowest quote
    await c.click(best.getByRole('button', { name: /^Award to/ }));
    const dialog = page.getByRole('dialog', { name: 'Award this shipment?' });
    await c.click(dialog.getByRole('button', { name: /^Award to/ }));
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Awarded', { exact: true }).first()).toBeVisible();
  },
  after: 'same',
});

task({
  id: '06',
  name: 'shipper: review and accept a POD that needs review',
  user: USERS.shipperHead,
  setup: async (request) => {
    const { anita, r } = await anitaSetup(request);
    const trip = await deliveredTrip(request, anita, r, 5);
    expect((await integration.pod(request, trip.number)).status()).toBe(200);
    return trip;
  },
  before: async (c, page, trip) => {
    const row = await homeRow(c, page, trip.number);
    if (row) await c.click(row.getByRole('link', { name: 'Review POD' }));
    else {
      await c.click(page.getByRole('link', { name: /PODs/ }));
      await c.click(page.getByRole('table', { name: 'Shipments' }).getByRole('link', { name: trip.number }));
    }
    await expect(page.getByRole('heading', { name: 'Delivered · POD needs a look' })).toBeVisible({ timeout: 60_000 });
    await c.click(page.getByRole('button', { name: /^Accept POD/ }));
    await expect.poll(() => status(page.request, trip.id)).toBe('POD_RECEIVED');
    await expect(page.getByRole('heading', { name: 'Delivered · POD needs a look' })).toHaveCount(0);
  },
  after: 'same',
});

task({
  id: '07',
  name: "shipper: open a carrier's rate card for edit",
  user: USERS.shipperHead,
  setup: async () => null,
  before: async (c, page) => {
    await c.click(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Master data' }));
    await c.click(page.getByRole('tab', { name: /Rate cards/ }));
    await c.click(page.getByRole('button', { name: 'Edit rate card for Kaveri Roadlines' }));
    await expect(page.getByRole('dialog', { name: 'Rate card: Kaveri Roadlines' })).toBeVisible();
  },
  after: 'same',
});

task({
  id: '08',
  name: 'shipper: open a record from a filtered list and return to it',
  user: USERS.shipperHead,
  setup: async (request) => {
    const { anita, r } = await anitaSetup(request);
    const trip = await book(anita, r);
    const lanes = (await (await anita.get('/lanes')).json()).lanes as { id: string; origin: string; destination: string; truckType: string }[];
    const lane = lanes.find((l) => l.origin === 'Chennai' && l.destination === 'Bengaluru' && l.truckType === '32ft MXL')!;
    return { ...trip, url: `/shipments?laneId=${lane.id}&days=all` };
  },
  startAt: (ctx) => ctx.url,
  before: async (c, page, ctx) => {
    await c.click(page.getByRole('table', { name: 'Shipments' }).getByRole('link', { name: ctx.number }));
    await detail(page, ctx.number);
    await c.back(); // the "← Shipments" breadcrumb drops the lane and date filters
    await expect(page).toHaveURL(new RegExp(ctx.url.replace('?', '\\?') + '$'));
    await expect(page.getByRole('table', { name: 'Shipments' }).getByRole('link', { name: ctx.number })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Booked in' })).toHaveValue('all');
    await expect(page.getByRole('combobox', { name: 'Lane' })).not.toHaveValue('');
  },
  after: async (c, page, ctx) => {
    await c.click(page.getByRole('table', { name: 'Shipments' }).getByRole('link', { name: ctx.number }));
    await detail(page, ctx.number);
    // The breadcrumb now returns to the list as it was (it used to drop the filters).
    await c.click(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Shipments' }));
    await expect(page).toHaveURL(new RegExp(ctx.url.replace('?', '\\?') + '$'));
    await expect(page.getByRole('table', { name: 'Shipments' }).getByRole('link', { name: ctx.number })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Booked in' })).toHaveValue('all');
    await expect(page.getByRole('combobox', { name: 'Lane' })).not.toHaveValue('');
  },
});

// ---------- carrier ----------

/** Opens a load from Home: its action row if shown, else the Shipments list. */
async function openLoad(c: Counter, page: Page, trip: { number: string }, tile: RegExp) {
  await page.waitForLoadState('networkidle');
  const row = await homeRow(c, page, trip.number);
  if (row) await c.click(row.getByRole('link').last());
  else {
    await c.click(page.getByRole('link', { name: tile }).first());
    await c.click(page.getByRole('table', { name: 'Shipments' }).getByRole('link', { name: trip.number }));
  }
  await h1(page, /→/);
}

task({
  id: '09',
  name: 'carrier: accept a quote request',
  user: USERS.carrier,
  setup: async (request) => {
    const { anita, r } = await anitaSetup(request);
    return book(anita, r, { pickupAddressId: r.chakan, dropAddressId: r.medchal, truckType: '32ft SXL', weightTonnes: 9 });
  },
  before: async (c, page, trip) => {
    await openLoad(c, page, trip, /Quote requests open/);
    await c.click(page.getByRole('button', { name: /^Accept ₹/ }));
    await expect(page.getByRole('heading', { name: /^You won this shipment/ })).toBeVisible();
  },
  after: 'same',
});

task({
  id: '10',
  name: 'carrier: assign truck and driver to a won shipment',
  user: USERS.carrier,
  setup: async (request) => {
    const { anita, r } = await anitaSetup(request);
    return awardedTrip(request, anita, r, { pune: true });
  },
  before: async (c, page, trip) => {
    await openLoad(c, page, trip, /Active shipments/);
    const truck = field(page, 'Truck');
    const driver = field(page, 'Driver');
    await expect(truck).toBeVisible();
    await page.waitForLoadState('networkidle');
    const prefilled = !!(await truck.inputValue()) && !!(await driver.inputValue());
    c.notes.push(prefilled ? 'truck and driver pre-filled by suggestion' : 'truck and driver chosen by hand');
    if (!(await truck.inputValue())) await c.pick(truck, (await truck.locator('option').nth(1).getAttribute('value'))!);
    if (!(await driver.inputValue())) await c.pick(driver, (await driver.locator('option').nth(1).getAttribute('value'))!);
    await c.click(page.getByRole('button', { name: 'Assign truck and driver' }));
    await expect(page.getByText('Truck and driver assigned.')).toBeVisible();
  },
  after: async (c, page, trip) => {
    await openLoad(c, page, trip, /Active shipments/);
    const truck = field(page, 'Truck');
    const driver = field(page, 'Driver');
    await expect(truck).toBeVisible();
    await page.waitForLoadState('networkidle');
    const prefilled = !!(await truck.inputValue()) && !!(await driver.inputValue());
    c.notes.push(prefilled ? 'truck and driver pre-filled by suggestion' : 'truck and driver chosen by hand');
    for (const box of [truck, driver])
      if (!(await box.inputValue())) {
        await c.click(box);
        await c.click(page.getByRole('listbox').getByRole('option').first());
      }
    await c.click(page.getByRole('button', { name: 'Assign truck and driver' }));
    await expect(page.getByText('Truck and driver assigned.')).toBeVisible();
  },
});

task({
  id: '11',
  name: 'carrier: mark Reached pickup then Loaded',
  user: USERS.carrier,
  setup: async (request) => {
    const { anita, r } = await anitaSetup(request);
    return readyTrip(request, anita, r);
  },
  before: async (c, page, trip) => {
    await openLoad(c, page, trip, /Active shipments/);
    await c.click(page.getByRole('button', { name: 'Reached pickup' }));
    const eta = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10) + 'T18:00';
    // The first measurement was on the code that still asked for the arrival time here.
    if (await field(page, 'Expected arrival at drop').count()) await c.type(field(page, 'Expected arrival at drop'), eta);
    await c.click(page.getByRole('button', { name: 'Loaded: start trip' }));
    await expect(page.getByRole('heading', { name: 'On the road' })).toBeVisible();
  },
  after: async (c, page, trip) => {
    // Both steps are recorded from Home, in one dialog: no page load.
    await c.click(page.getByRole('button', { name: `Update trip ${trip.number}` }));
    const dialog = page.getByRole('dialog');
    await c.click(dialog.getByRole('button', { name: 'Reached pickup' }));
    await c.click(dialog.getByRole('button', { name: 'Loaded: start trip' }));
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('trip-update-row').filter({ hasText: trip.number })).toContainText('On the road');
  },
});

task({
  id: '12',
  name: 'carrier: open a truck for edit',
  user: USERS.carrier,
  setup: async (request) => {
    const trucks = (await (await (await asUser(request, USERS.carrier)).get('/carrier/trucks')).json()).trucks as { number: string }[];
    return trucks[trucks.length - 1].number;
  },
  before: async (c, page, number) => {
    await c.click(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Carrier management' }));
    await c.click(page.getByRole('button', { name: `Edit ${number}` }));
    await expect(page.getByRole('dialog')).toContainText(number);
  },
  after: 'same',
});
