import { execSync } from 'child_process';
import path from 'path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { testDatabaseUrl } from '../test-env';
import { USERS, asUser, expect, loginUi, uniq } from './helpers';
import { book, carrierAccepts, refs } from './trips.helpers';

/**
 * Shared steps for the simple booking flow of the chat assistant (shipper): Book a shipment -> mode choice -> the one trip form
 * (route, date and slot, goods and weight; the first truck that fits is assigned) -> review card -> Confirm. Used by the booking specs.
 */
export const panel = (page: Page) => page.getByTestId('assistant-panel');
export const input = (page: Page) => page.getByTestId('assistant-input');
export const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
export const lastReply = (page: Page) => replies(page).last();
export const userMessages = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');
export const chips = (page: Page) => lastReply(page).getByTestId('assistant-chip');
export const card = (page: Page) => page.getByTestId('assistant-action-card').last();
export const cardLine = (page: Page, label: string) => card(page).locator(`[data-testid="assistant-action-line"][data-label="${label}"]`);
/** The open (not yet sent) trip form: route, date and slot, goods, packages and weight, with its one Continue. */
export const tripForm = (page: Page) => page.locator('[data-testid="assistant-group"][data-group="trip"]:not([aria-disabled="true"])').last();
/** Every trip form, open or already sent. */
export const allTripForms = (page: Page) => page.locator('[data-testid="assistant-group"]');
export const modeChoice = (page: Page) => page.getByTestId('assistant-mode-choice').last();
export const shotDir = (name: string) => `../docs/assistant/screenshots/simple-booking/${name}`;
export const shot = (page: Page, name: string) => panel(page).screenshot({ path: shotDir(`${name}.png`) });

/** The seed company's lanes with carriers (Sunrise Foods). */
export const LANE_A = { pickup: 'Ambattur DC, Chennai', drop: 'Hosur Plant, Bengaluru', truck: '32ft MXL', weight: '16', carriers: 3 };
export const LANE_B = { pickup: 'Chakan Warehouse, Pune', drop: 'Medchal DC, Hyderabad', truck: '32ft SXL', weight: '8', carriers: 2 };

/** Tomorrow in India as yyyy-mm-dd. */
export const dayIn = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

export async function openChat(page: Page, user: { email: string; password: string } = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
  await expect(replies(page).first()).toContainText('What can I help you with today?');
}

export async function type(page: Page, text: string) {
  await input(page).fill(text);
  await input(page).press('Enter');
}

/** Clicks a choice in the latest reply (or one of its More options list). */
export async function choose(page: Page, label: string | RegExp) {
  const o = lastReply(page).locator('[data-testid="assistant-chip"], [data-testid="assistant-list-option"]').filter({ hasText: label }).first();
  await expect(o).toBeVisible();
  await o.click();
}

/** Click "Book a shipment" on the opening menu. */
export async function clickBook(page: Page) {
  await page.getByTestId('assistant-chip').filter({ hasText: /^Book a shipment$/ }).first().click();
}

/** After a booking request: with history the suggestions come first, so New shipment is taken; then the mode choice shows. */
export async function skipHistory(page: Page) {
  const mode = page.getByTestId('assistant-mode-choice').last();
  const history = lastReply(page).getByTestId('assistant-chip').filter({ hasText: 'New shipment' });
  await expect(mode.or(history).first()).toBeVisible();
  if (await history.count()) await history.click();
  await expect(modeChoice(page)).toBeVisible();
}

/** Click Book a shipment and get to the mode choice, whether the user has history or not. */
export async function beginBooking(page: Page) {
  await clickBook(page);
  await skipHistory(page);
}

export async function chooseMode(page: Page, mode: 'Contract' | 'Broadcast') {
  await expect(modeChoice(page)).toBeVisible();
  await modeChoice(page).getByTestId('assistant-chip').filter({ hasText: new RegExp(`^${mode} Booking`) }).click();
  await expect(tripForm(page)).toBeVisible();
}

export interface Cargo {
  material?: string;
  qty?: string;
  unit?: string;
  weight?: string;
  weightUnit?: string;
}

export interface Trip extends Cargo {
  /** false: fill the fields and stop before Continue. */
  submit?: boolean;
  pickup?: string;
  drop?: string;
  date?: string;
  slot?: string;
}

/** Fills every field of the one trip form and presses its one Continue. Does not wait for what follows. */
export async function fillTrip(page: Page, t: Trip = {}) {
  const { pickup = LANE_B.pickup, drop = LANE_B.drop, date = dayIn(1), slot = '09:00', material = 'Spices', qty = '10', unit = 'Cartons', weight = LANE_B.weight, weightUnit = 'tonnes', submit = true } = t;
  const g = tripForm(page);
  await expect(g).toBeVisible();
  await g.getByTestId('assistant-route-pickup').fill(pickup);
  await g.getByTestId('assistant-route-drop').fill(drop);
  await g.getByTestId('assistant-date').fill(date);
  await g.locator(`[data-testid="assistant-slot"][data-value="${slot}"]`).click();
  await g.getByTestId('assistant-field-material').fill(material);
  await g.getByTestId('assistant-field-packageQty').fill(qty);
  await g.getByTestId('assistant-field-packageUnit').selectOption(unit);
  await g.getByTestId('assistant-field-weight').fill(weight);
  await g.getByTestId('assistant-field-weightUnit').selectOption(weightUnit);
  if (submit) await g.getByTestId('assistant-group-ok').click();
}

/** Changes the truck on the review card (the Change link of the Truck line) and waits for the card to show it. */
export async function changeTruck(page: Page, truck: string) {
  await card(page).locator('[data-testid="summary-edit"][data-key="truckType"]').click();
  const editor = card(page).getByTestId('summary-editor');
  await editor.locator('select').selectOption(truck);
  await editor.getByTestId('summary-save').click();
  await expect(cardLine(page, 'Truck')).toContainText(truck);
}

/** Method, then the one trip form, up to the review card. The lane's truck is set on the card when the assigned one differs (truck: false keeps the assigned one). */
export async function bookToCard(
  page: Page,
  o: { mode?: 'Contract' | 'Broadcast'; lane?: typeof LANE_B; cargo?: Cargo; date?: string; slot?: string; truck?: string | false } = {},
) {
  const { mode = 'Broadcast', lane = LANE_B, cargo, date, slot, truck = lane.truck } = o;
  await chooseMode(page, mode);
  await fillTrip(page, { pickup: lane.pickup, drop: lane.drop, weight: lane.weight, date, slot, ...cargo });
  await expect(card(page)).toBeVisible();
  if (truck && !(await cardLine(page, 'Truck').innerText()).includes(truck)) await changeTruck(page, truck);
}

export async function confirmCard(page: Page): Promise<string> {
  await card(page).getByTestId('assistant-action-confirm').click();
  await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
  return /SH-\d+/.exec((await card(page).getByTestId('assistant-action-result').textContent()) ?? '')![0];
}

/** Trips of Anita's company whose goods are this material (by the API), newest first. */
export async function tripsOf(request: APIRequestContext, q: string, user = USERS.shipperHead) {
  const api = await asUser(request, user);
  const res = (await (await api.get(`/trips?days=0&q=${encodeURIComponent(q)}`)).json()) as { total: number; trips: { id: string; number: string }[] };
  return res;
}

/** A fake browser speech service for the voice tests: the test says what was heard, or makes it fail. */
export async function fakeSpeech(page: Page) {
  await page.route('**/api/assistant/voice', (r) => r.fulfill({ json: { enabled: false } }));
  await page.addInitScript(() => {
    type Rec = { lang: string; onresult: ((e: unknown) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null; onspeechend: (() => void) | null };
    const w = window as unknown as Record<string, unknown>;
    const state: { rec: Rec | null; fail: string | null; started: number } = { rec: null, fail: null, started: 0 };
    w.__speech = state;
    w.SpeechRecognition = class {
      lang = '';
      onresult: Rec['onresult'] = null;
      onerror: Rec['onerror'] = null;
      onend: Rec['onend'] = null;
      onspeechend: Rec['onspeechend'] = null;
      start() {
        state.started += 1;
        state.rec = this as unknown as Rec;
        if (state.fail) {
          const code = state.fail;
          setTimeout(() => {
            this.onerror?.({ error: code });
            this.onend?.();
          }, 20);
        }
      }
      stop() {
        setTimeout(() => this.onend?.(), 20);
      }
      abort() {
        setTimeout(() => this.onend?.(), 20);
      }
    };
    w.__say = (text: string, final = true) => {
      state.rec?.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: final, length: 1 })] });
    };
  });
}
export const say = (page: Page, text: string, final = true) => page.evaluate(([t, f]) => (window as unknown as { __say: (a: string, b: boolean) => void }).__say(t as string, f as boolean), [text, final] as const);
export const failSpeech = (page: Page, code: string) => page.evaluate((c) => ((window as unknown as { __speech: { fail: string } }).__speech.fail = c), code);

export type Loc = Locator;

const backend = path.join(__dirname, '..', '..', 'backend');
/** Runs a few lines against the test database with the Prisma client. */
const db = (code: string) =>
  execSync(`node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code}})().finally(()=>p.$disconnect())"`, {
    cwd: backend,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString();

/** A shipper company with no shipments at all (and two saved addresses), logged in with the seed shipper password. */
export async function freshShipper(request: APIRequestContext) {
  const tag = uniq();
  const email = `fresh-${tag}@freshco.test`;
  db(
    `const m=await p.user.findUnique({where:{email:'${USERS.otherShipper.email}'}});` +
      `const co=await p.company.create({data:{name:'Fresh Co ${tag}',type:'SHIPPER'}});` +
      `await p.user.create({data:{name:'Farah N',email:'${email}',role:'LOGISTICS_HEAD',companyId:co.id,passwordHash:m.passwordHash,isActive:true}});`,
  );
  const user = { email, password: USERS.otherShipper.password };
  const api = await asUser(request, user);
  for (const [name, city] of [['Fresh Plant', 'Madurai'], ['Fresh DC', 'Trichy']])
    expect((await api.post('/addresses', { name, city, line1: 'Test road', kind: 'BOTH' })).status()).toBe(201);
  expect(((await (await api.get('/bookings/recent')).json()) as { recent: unknown[] }).recent).toEqual([]);
  return user;
}

/** One accepted contract shipment on Pune -> Hyderabad for Anita, so her chat has history to offer. Returns its number. */
export async function pastShipment(request: APIRequestContext, goods = `History goods ${uniq()}`) {
  const anita = await asUser(request, USERS.shipperHead);
  const r = await refs(anita);
  const t = await book(anita, r, {
    pickupAddressId: r.chakan, dropAddressId: r.medchal, truckType: '32ft SXL', sourcingMode: 'CONTRACT', carrierIds: [r.kaveri],
    materials: [{ name: goods, packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 9,
  });
  expect((await carrierAccepts(request, t.number, r.kaveri)).status()).toBe(200);
  return { number: t.number, goods };
}

/** How many shipments the company has (the list's own total, all dates). */
export async function tripCount(request: APIRequestContext, user = USERS.shipperHead): Promise<number> {
  const api = await asUser(request, user);
  return ((await (await api.get('/trips?days=0')).json()) as { total: number }).total;
}
