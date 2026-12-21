import type { APIRequestContext, Page } from '@playwright/test';
import { giveFleet } from './fleet.helpers';
import { USERS, asUser, expect, loginUi, uniq } from './helpers';
import { LOC } from './trips.helpers';

/**
 * Shared steps for the five-step booking in the assistant (booking-steps ui and phone specs).
 * A "tap" is a click or one filled field; helpers add to `taps.n` so a test can report the measured count.
 */
export type Taps = { n: number };
export const taps = (): Taps => ({ n: 0 });
const bump = (t?: Taps) => {
  if (t) t.n += 1;
};

export const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
export const lastReply = (page: Page) => replies(page).last();
export const form = (page: Page) => lastReply(page).getByTestId('assistant-form');
export const stepEl = (page: Page) => form(page).getByTestId('assistant-form-step');
export const field = (page: Page, key: string) => form(page).locator(`[data-field="${key}"]`);
export const actionCard = (page: Page) => lastReply(page).getByTestId('assistant-action-card');
/** A picture of the assistant panel; `toButton` first scrolls the card's main button into view so it is not cut off. */
export async function shot(page: Page, name: string, toButton = false) {
  if (toButton) {
    const btn = lastReply(page).locator('[data-testid="assistant-form-next"], [data-testid="assistant-form-submit"]').first();
    if (await btn.count()) await btn.scrollIntoViewIfNeeded();
  }
  await page.getByTestId('assistant-panel').screenshot({ path: `../docs/assistant/screenshots/${name}.png` });
}

/** The seed company's two lanes with carriers (Sunrise Foods). Bookings are made here so demo counts stay fixed. */
export const LANE_A = { pickup: 'Ambattur DC, Chennai', drop: 'Hosur Plant, Bengaluru', truck: '32ft MXL', weight: '16', carriers: 3 };
export const LANE_B = { pickup: 'Chakan Warehouse, Pune', drop: 'Medchal DC, Hyderabad', truck: '32ft SXL', weight: '8', carriers: 2 };
export const BROADCAST = 'Broadcast - carriers quote, you award';
export const CONTRACT = 'Contract - first to accept wins';

export async function openAssistant(page: Page, user: { email: string; password: string } = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(page.getByTestId('assistant-panel')).toBeVisible();
}

export async function startBooking(page: Page) {
  await page.getByTestId('assistant-starter').filter({ hasText: 'Book a shipment' }).click();
  await expect(form(page)).toBeVisible();
}

export async function openBooking(page: Page, user: { email: string; password: string } = USERS.shipperHead) {
  await openAssistant(page, user);
  await startBooking(page);
}

/** The text of the card now open ("Shipment booking: Step N of 5"), whether a question card or the review card. */
export async function progress(page: Page): Promise<string> {
  const q = form(page).getByTestId('assistant-form-progress-text');
  const a = actionCard(page).getByTestId('assistant-action-step');
  await expect(q.or(a).first()).toBeVisible();
  return ((await (await q.count() ? q : a).first().textContent()) ?? '').trim();
}

export async function pickPlace(page: Page, key: 'pickup' | 'drop', label: string, t?: Taps) {
  const f = field(page, key);
  const box = f.locator('input[data-testid="assistant-form-combobox"]');
  await box.click();
  // The open list shows only the first matches: typing the label narrows it to the address wanted.
  await box.fill(label);
  await f.getByRole('option', { name: label, exact: true }).click();
  bump(t);
}

/** Step 1, the method: one tap, and the card moves on to the route. No carrier or contract is shown. */
export async function chooseMethod(page: Page, mode: 'Broadcast' | 'Contract', t?: Taps) {
  await expect(stepEl(page)).toHaveAttribute('data-step', 'method');
  await field(page, 'sourcingMode').getByRole('button', { name: new RegExp(`^${mode}`) }).click();
  bump(t);
  await expect(stepEl(page)).toHaveAttribute('data-step', 'route');
}

/** Step 2: both places by taps; the card moves on to the suggested trucks by itself. */
export async function fillRoute(page: Page, pickup: string, drop: string, t?: Taps) {
  await expect(stepEl(page)).toHaveAttribute('data-step', 'route');
  await pickPlace(page, 'pickup', pickup, t);
  await pickPlace(page, 'drop', drop, t);
  await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
}

/** The suggested trucks of step 3. */
export const truckCards = (page: Page) => field(page, 'truckType').getByTestId('assistant-form-option');
export const truckCard = (page: Page, name: string) => field(page, 'truckType').locator(`[data-testid="assistant-form-option"][data-truck="${name}"]`);
/** The truck types on screen, in order. */
export const truckNames = async (page: Page) => truckCards(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-truck') ?? ''));

/** Step 3: one tap on a suggested truck; the card moves on to the details. */
export async function chooseTruck(page: Page, name: string, t?: Taps) {
  await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
  await truckCard(page, name).click();
  bump(t);
  await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
}

export async function typeMaterial(page: Page, name: string) {
  const box = field(page, 'material').locator('input[data-testid="assistant-form-combobox"]');
  await box.fill(name);
  await box.press('Tab'); // leaving the box keeps what was typed
}

export interface Cargo {
  material?: string;
  qty?: string;
  unit?: string;
  weight?: string;
  weightUnit?: string;
  day?: 'Today' | 'Tomorrow' | 'Day after';
  /** A date typed in the date box (yyyy-mm-dd) instead of a day chip. */
  date?: string;
  time?: string;
}

/** Step 4, filled as a shipper would: material, packages, unit, weight, date and time. Does not press Review. */
export async function fillDetails(page: Page, c: Cargo = {}, t?: Taps) {
  const { material = 'Wheat atta', qty = '200', unit = 'Bags', weight = '16', weightUnit, day = 'Tomorrow', date, time = '09:00' } = c;
  await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
  if (material) {
    await typeMaterial(page, material);
    bump(t);
  }
  if (qty) {
    await field(page, 'packageQty').getByRole('spinbutton').fill(qty);
    bump(t);
  }
  if (unit) {
    await field(page, 'packageUnit').getByRole('combobox').selectOption(unit);
    bump(t);
  }
  if (weight) {
    await field(page, 'weight').getByRole('spinbutton').fill(weight);
    bump(t);
  }
  if (weightUnit) await field(page, 'weightUnit').getByRole('combobox').selectOption(weightUnit);
  if (date) {
    await field(page, 'pickupDate').locator('input[type="date"]').fill(date);
    bump(t);
  } else if (day) {
    await field(page, 'pickupDate').getByRole('button', { name: day }).click();
    bump(t);
  }
  if (time) {
    await field(page, 'reportingAt').getByTestId('assistant-form-option').filter({ hasText: time }).click();
    bump(t);
  }
}

/** The carriers listed in step 4 (Contract). */
export const carrierRows = (page: Page) => field(page, 'carriers').getByTestId('finalize-carrier');
export const carrierNames = async (page: Page) => carrierRows(page).evaluateAll((els) => els.map((e) => (e.querySelector('label span span') as HTMLElement | null)?.textContent?.trim() ?? ''));
export const carrierRow = (page: Page, name: string) => carrierRows(page).filter({ hasText: name });

/** Ticks one carrier in step 4 (Contract). */
export async function tickCarrier(page: Page, name: string, t?: Taps) {
  await carrierRow(page, name).getByRole('checkbox').check();
  bump(t);
}

export async function continueStep(page: Page, t?: Taps) {
  await form(page).getByTestId('assistant-form-next').click();
  bump(t);
}

export async function review(page: Page, t?: Taps) {
  await form(page).getByTestId('assistant-form-submit').click();
  bump(t);
  await expect(actionCard(page)).toBeVisible();
}

/** The whole booking up to the review card on one of Anita's lanes (Broadcast unless told otherwise). */
export async function bookToCard(
  page: Page,
  o: {
    lane?: typeof LANE_A;
    mode?: 'Broadcast' | 'Contract';
    ticks?: string[];
    reference?: string;
    cargo?: Cargo;
    body?: string;
    t?: Taps;
  } = {},
) {
  const { lane = LANE_B, mode = 'Broadcast', ticks = ['Kaveri Roadlines'], reference, cargo, body, t } = o;
  await chooseMethod(page, mode, t);
  await fillRoute(page, lane.pickup, lane.drop, t);
  if (body) {
    await field(page, 'bodyType').getByRole('combobox').selectOption(body);
    if (t) t.n += 1;
  }
  await chooseTruck(page, lane.truck, t);
  await fillDetails(page, { weight: lane.weight, ...cargo }, t);
  if (reference) {
    await form(page).getByTestId('assistant-form-optional').locator('summary').click();
    await field(page, 'reference').getByRole('textbox').fill(reference);
    if (t) t.n += 1;
  }
  if (mode === 'Contract') {
    await expect(carrierRows(page).first()).toBeVisible();
    for (const c of ticks) await tickCarrier(page, c, t);
  } else await expect(form(page).getByTestId('assistant-form-broadcast-count')).toBeVisible();
  await review(page, t);
}

/** Trips of Anita's company carrying this reference (by the API, the way the shipments list finds them). */
export async function tripsWithRef(request: import('@playwright/test').APIRequestContext, ref: string) {
  const api = await asUser(request, USERS.shipperHead);
  const res = (await (await api.get(`/trips?days=0&q=${encodeURIComponent(ref)}`)).json()) as {
    total: number;
    trips: { id: string; number: string; reference?: string | null }[];
  };
  return res;
}

// ---------- own data: cities, carriers and contracts made for one test, so counts never depend on other specs ----------

const letters = () => Array.from({ length: 7 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
const mobile = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

/** Own pickup, drop and a third city (all new), plus helpers to make carriers and rate cards on them. */
export async function ownRoute(request: import('@playwright/test').APIRequestContext) {
  const anita = await asUser(request, USERS.shipperHead);
  const o = cap(letters());
  const d = cap(letters());
  const other = cap(letters());
  const addr = async (name: string, city: string, kind: string) =>
    (await (await anita.post('/addresses', { ...LOC, name: `${name} ${uniq()}`, city, line1: 'Test road', kind })).json()).address as { id: string; name: string; city: string };
  const pickup = await addr('Own pickup', o, 'PICKUP');
  const drop = await addr('Own drop', d, 'DROP');
  const otherDrop = await addr('Own other drop', other, 'DROP');
  const carrier = async (label: string) => (await (await anita.post('/carriers', { name: `${label} ${uniq()}`, phone: mobile() })).json()).carrier as { id: string; name: string };
  const card = async (carrierId: string, lines: Record<string, unknown>[], over: Record<string, unknown> = {}) => {
    const res = await anita.put(`/rate-cards/${carrierId}`, { lines, ...over });
    expect([200, 201], await res.text()).toContain(res.status());
  };
  const line = (rate: number, truckType = '32ft MXL', destination = d) => ({ origin: o, destination, truckType, rate, transitDays: 2 });
  const label = (a: { name: string; city: string }) => `${a.name}, ${a.city}`;
  return { anita, o, d, other, pickup, drop, otherDrop, carrier, card, line, label };
}

/** Today plus n days in India, as yyyy-mm-dd (the booking's own calendar). */
export const dayIn = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

/** The same ids and names the route-availability API gives for a method and route: [truck type, carriers, free trucks, carriers named] by type. */
export type Suggested = Map<string, { carriers: number; free: number }>;
export async function apiSuggested(
  anita: Awaited<ReturnType<typeof asUser>>,
  mode: 'CONTRACT' | 'BROADCAST',
  pickupId: string,
  dropId: string,
  date?: string,
): Promise<Suggested> {
  const q = new URLSearchParams({ mode, pickupAddressId: pickupId, dropAddressId: dropId });
  if (date) q.set('pickupDate', date);
  const res = await anita.get(`/bookings/route-availability?${q}`);
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as { carriers: { trucks: { truckType: string; freeCount: number | null }[] }[]; otherContracts: { trucks: { truckType: string; freeCount: number | null }[] }[] };
  const rows = mode === 'CONTRACT' ? [...body.carriers, ...body.otherContracts] : body.carriers;
  const out: Suggested = new Map();
  for (const c of rows)
    for (const t of c.trucks) {
      const e = out.get(t.truckType) ?? { carriers: 0, free: 0 };
      e.carriers += 1;
      e.free += t.freeCount ?? 0;
      out.set(t.truckType, e);
    }
  return out;
}

/**
 * Own data on a route nobody else uses. From o to d: Alpha 32ft MXL; Bravo 32ft MXL and 19ft; Charlie 19ft (all contracts);
 * Laneonly 32ft SXL (a lane carrier, no contract). From o to `other`: only Bravo, 32ft MXL. So the trucks differ by method and by route.
 */
export async function world(request: APIRequestContext) {
  const r = await ownRoute(request);
  const a = await r.carrier('Alpha');
  const b = await r.carrier('Bravo');
  const c = await r.carrier('Charlie');
  const l = await r.carrier('Laneonly');
  // Booking asks only carriers with a free truck and driver that day.
  giveFleet([a.id, b.id, c.id, l.id]);
  await r.card(a.id, [r.line(30000)]);
  await r.card(b.id, [r.line(32000), r.line(27000, '19ft'), r.line(26000, '32ft MXL', r.other)]);
  await r.card(c.id, [r.line(25000, '19ft')]);
  const lane = await r.anita.post('/lanes', { origin: r.o, destination: r.d, truckType: '32ft SXL', carrierIds: [l.id] });
  expect(lane.status(), await lane.text()).toBe(201);
  return { ...r, a, b, c, l, from: r.label(r.pickup), to: r.label(r.drop), toOther: r.label(r.otherDrop) };
}

