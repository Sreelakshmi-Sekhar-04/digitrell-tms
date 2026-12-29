import { execFileSync } from 'child_process';
import path from 'path';
import type { Locator, Page } from '@playwright/test';
import { testDatabaseUrl } from '../test-env';
import { LOC, USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { book, bookPune, carrierAccepts, refs, tomorrow } from './trips.helpers';

/**
 * Fast booking in the assistant: five questions asked one at a time, by taps (pickup, drop, material, weight, date and
 * time), the past bookings of the chosen route as one-tap suggestions, and one card. The truck, packages, carrier
 * search and carriers are suggested and can be changed in the card before Confirm. Anita (Sunrise Foods) books, so the
 * demo company keeps its fixed shipments.
 */
const SHOTS = '../docs/assistant/screenshots/fast-booking';
const IST = (days = 0) => new Date(Date.now() + 5.5 * 3600_000 + days * 86400_000).toISOString().slice(0, 10);

const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const summary = (page: Page) => page.getByTestId('assistant-action-card').last();
const line = (page: Page, label: string) => summary(page).locator(`[data-testid="assistant-action-line"][data-label="${label}"]`);
/** The carriers the card will ask (the checklist under its lines). */
const carriers = (page: Page) => summary(page).locator('fieldset');
const shot = (page: Page, name: string) => page.getByTestId('assistant-panel').screenshot({ path: `${SHOTS}/${name}.png` });

const panel = (page: Page) => page.getByTestId('assistant-panel');
const userBubbles = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');
/** The latest question is on screen with its choices. */
const asked = (page: Page, text: string | RegExp) => expect(lastReply(page)).toContainText(text);
/** Taps a choice of the latest question; under More options when it is not one of the first shown. */
async function choose(page: Page, label: string) {
  const reply = lastReply(page);
  const direct = reply.locator(`[data-testid="assistant-chip"][data-value="${label}"]`);
  await expect(reply.getByTestId('assistant-chip').first()).toBeVisible();
  if (await direct.count()) return direct.click();
  await reply.getByTestId('assistant-more').click();
  await lastReply(page).locator(`[data-testid="assistant-list-option"][data-value="${label}"]`).click();
}
async function typeIn(page: Page, text: string) {
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-input').press('Enter');
}
async function openChat(page: Page, user: { email: string; password: string } = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
}
/** Book a shipment, then the first question: where from. */
async function startBooking(page: Page, user: { email: string; password: string } = USERS.shipperHead) {
  await openChat(page, user);
  await lastReply(page).getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ }).click();
  await asked(page, 'Pickup from?');
}
/** The material question: on its own, or under the past trips of the route. */
const MATERIAL_Q = /Material\?/;
const STREAM_URL = '**/api/assistant/messages/stream';
const PICKUP = 'Ambattur DC, Chennai';
const DROP = 'Hosur Plant, Bengaluru';
/** Pickup and drop by taps; the route's past bookings (if any) are asked next. */
async function chooseRoute(page: Page, pickup = PICKUP, drop = DROP) {
  await choose(page, pickup);
  await asked(page, 'Drop to?');
  await choose(page, drop);
}
/** Material and weight typed, then the first pickup time: the card is prepared. */
async function answerRest(page: Page, v: { material: string; weight: string }) {
  await asked(page, 'Material?');
  await typeIn(page, v.material);
  await asked(page, 'Weight?');
  await typeIn(page, v.weight);
  await asked(page, 'Pickup time?');
  await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
}
async function confirm(page: Page) {
  await summary(page).getByTestId('assistant-action-confirm').click();
  await expect(summary(page)).toHaveAttribute('data-status', 'CONFIRMED');
  const text = (await summary(page).getByTestId('assistant-action-result').textContent()) ?? '';
  return /SH-\d+/.exec(text)![0];
}
/** Changes one summary line in the card (not counted: the tests call it out where it is part of a flow). */
async function changeLine(page: Page, key: string, fill: (editor: Locator) => Promise<void>) {
  await summary(page).locator(`[data-testid="summary-edit"][data-key="${key}"]`).first().click();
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
  const material = `Rice bran oil ${uniq()}`;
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
  test('five questions, one at a time; everything else is suggested, then Confirm books it', async ({ page, request }) => {
    const { material } = await pastContractShipment(request);
    await startBooking(page);
    // Only the five things are asked: no method, repeat or new, truck, packages or carriers.
    await expect(panel(page)).not.toContainText('How would you like to arrange transportation?');
    await expect(panel(page)).not.toContainText('repeat a previous shipment');
    await expect(lastReply(page).getByTestId('assistant-chip').first()).toBeVisible();
    await shot(page, '01-pickup');
    await choose(page, PICKUP);
    await asked(page, 'Drop to?');
    await expect(userBubbles(page).last()).toContainText(PICKUP);
    await shot(page, '02-drop');
    await choose(page, DROP);
    // This route has been booked before: the past trips and the material question are one message.
    await asked(page, 'Your past trips on this route:');
    await asked(page, 'Material?');
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: `${material} · 16 tonnes` })).toBeVisible();
    await shot(page, '03-route-suggestions');
    await typeIn(page, material);
    await asked(page, 'Weight?');
    await expect(lastReply(page).locator('input, select')).toHaveCount(0);
    await shot(page, '05-weight');
    await typeIn(page, '8 tonnes');
    await asked(page, 'Pickup time?');
    await onlyPicker(page);
    await shot(page, '06-when');
    await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
    await expect(summary(page)).toBeVisible();
    // What the server works out (truck, packages, availability) is not shown to the shipper.
    for (const label of ['Truck', 'Packages', 'Body type', 'Truck availability']) await expect(line(page, label)).toHaveCount(0);
    // Half the weight of the last booking (16 t, 20 drums): half the drums.
    await expect(line(page, 'Weight').getByTestId('summary-suggested')).toHaveCount(0);
    await expect(carriers(page)).toContainText('Kaveri Roadlines');
    await shot(page, '07-card');
    const number = await confirm(page);
    await shot(page, '08-booked');
    const made = await tripOf(request, number);
    expect(made.materials[0]).toMatchObject({ name: material, packageQty: 10, packageUnit: 'Drums' });
    expect(made.weightTonnes).toBe(8);
    expect(made.pickupDate.slice(0, 10) >= IST(0)).toBe(true);
  });

  test('tapping a past booking of the route goes straight to the card with its material and weight; the original is unchanged', async ({ page, request }) => {
    const { trip: original, material } = await pastContractShipment(request);
    const before = await tripOf(request, original.number);
    await startBooking(page);
    await chooseRoute(page);
    await asked(page, 'Your past trips on this route');
    expect(await lastReply(page).locator('[data-testid="assistant-chip"]:not([aria-pressed])').count()).toBeLessThanOrEqual(3);
    // The newest booking of the route is first: goods, weight, usual time and how often.
    const first = lastReply(page).getByTestId('assistant-chip').first();
    await expect(first).toContainText(`${material} · 16 tonnes`);
    // The complete data of the trip, and no price.
    await expect(first).toContainText(/Usually \d+:\d\d [ap]m/);
    await expect(first).toContainText('Carrier: Kaveri Roadlines');
    await expect(first).toContainText(original.number);
    await expect(first).toContainText(/booked (once|\d+ times) · last \d+ \w+/);
    await expect(first).not.toContainText('₹');
    await expect(first).not.toContainText(/Drums|32ft|MXL/);
    await first.click();
    // No more questions: the card, with the goods, weight and the next valid day.
    await expect(summary(page)).toBeVisible();
    await expect(line(page, 'Material')).toContainText(material);
    await expect(line(page, 'Weight')).toContainText('16 t');
    // The trip's packages and truck are booked, not shown.
    await expect(line(page, 'Packages')).toHaveCount(0);
    await expect(line(page, 'Truck')).toHaveCount(0);
    await expect(panel(page)).not.toContainText(/\d+\s*ft\b|\b[MS]XL\b|Drums|Packages|Truck availability|Truck:/);
    await expect(summary(page).getByTestId('assistant-action-confirm')).toBeEnabled();
    const number = await confirm(page);
    expect(number).not.toBe(original.number);
    expect(await tripOf(request, original.number)).toEqual(before);
    const made = await tripOf(request, number);
    // Nothing about the truck or packages was shown in the whole chat, yet the trip's are booked.
    expect(made.truckType).toBe('32ft MXL');
    expect(made.materials[0]).toMatchObject({ name: material, packageQty: 20, packageUnit: 'Drums' });
  });

  test('the past trips and the material options are one message; tapping a material continues to the weight', async ({ page, request }) => {
    await pastContractShipment(request);
    await startBooking(page);
    await chooseRoute(page);
    const msg = lastReply(page);
    await asked(page, 'Your past trips on this route');
    await asked(page, 'Material?');
    // Trip cards (rows) and the material options (pills) sit in the same message.
    await expect(msg.locator('[data-testid="assistant-chip"]').filter({ hasText: /tonnes/ }).first()).toBeVisible();
    const pills = msg.locator('button[data-testid="assistant-chip"][aria-pressed]');
    await expect(pills.first()).toBeVisible();
    const name = ((await pills.first().getAttribute('data-value')) ?? '').trim();
    await shot(page, '04-trips-and-material');
    await pills.first().click();
    await expect(userBubbles(page).last()).toContainText(name);
    await asked(page, 'Weight?');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  });

  test('a refused weight is said in the chat and only the weight is asked again', async ({ page }) => {
    await startBooking(page);
    // Nothing is booked on this lane: the answers are typed.
    await choose(page, 'Chakan Warehouse, Pune');
    await choose(page, 'Medchal DC, Hyderabad');
    await asked(page, MATERIAL_Q);
    await typeIn(page, 'Steel parts');
    await asked(page, 'Weight?');
    await typeIn(page, '58 tonnes');
    await asked(page, 'Pickup time?');
    await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
    await asked(page, 'more than one truck can carry');
    await asked(page, 'Weight?');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    await shot(page, '09-weight-refused');
    // Only the weight is asked again: the places, material and time are kept and not asked a second time.
    await expect(replies(page).filter({ hasText: 'Weight?' })).toHaveCount(2);
    for (const q of ['Pickup from?', 'Drop to?', MATERIAL_Q, 'Pickup time?'])
      await expect(replies(page).filter({ hasText: q })).toHaveCount(1);
    await typeIn(page, '5 tonnes'); // the refused weight is answered again; the time already given is kept
    await expect(summary(page)).toBeVisible();
    await expect(line(page, 'Material')).toContainText('Steel parts');
    await expect(line(page, 'Weight')).toContainText('5 t');
  });

  test('once an answer is given, the earlier messages are not actionable: chosen chip ticked, the rest disabled, also after a refresh', async ({ page }) => {
    await startBooking(page);
    // The greeting's chips are history once the booking has started from them.
    // The chips sit under the greeting's bubble, in the same message.
    const greeting = replies(page).filter({ has: page.getByTestId('assistant-empty') });
    await expect(greeting.getByTestId('assistant-chip').first()).toBeDisabled();
    await expect(greeting.getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ })).toHaveAttribute('aria-pressed', 'true');
    await choose(page, PICKUP);
    await asked(page, 'Drop to?');
    const pickupQ = replies(page).filter({ hasText: 'Pickup from?' });
    const live = async () => {
      const chips = pickupQ.getByTestId('assistant-chip');
      const n = await chips.count();
      for (let k = 0; k < n; k++) await expect(chips.nth(k)).toBeDisabled();
      await expect(pickupQ.getByTestId('assistant-chip').filter({ hasText: PICKUP.split(',')[0]! }).first()).toHaveAttribute('aria-pressed', 'true');
      // Everything in an earlier message is off (inert), including More options: forcing a click does nothing.
      await expect(pickupQ.locator('[inert]')).toHaveCount(1);
      const count = await replies(page).count();
      for (const id of ['assistant-more', 'assistant-picker-ok']) {
        const b = pickupQ.getByTestId(id);
        if (await b.count()) await b.first().click({ force: true, timeout: 2000 }).catch(() => undefined);
      }
      expect(await replies(page).count()).toBe(count);
      // The open question is still live.
      expect(await lastReply(page).getByTestId('assistant-chip').first().isEnabled()).toBe(true);
    };
    await live();
    await page.reload();
    await expect(page.getByTestId('assistant-panel')).toBeVisible();
    await asked(page, 'Drop to?');
    await live();
  });

  test('typed answers work at every step, and Back changes an earlier answer', async ({ page }) => {
    await startBooking(page);
    await typeIn(page, 'Ambattur');
    await asked(page, 'Drop to?');
    await typeIn(page, 'Hosur');
    // Past bookings of the route, or the material: typing the goods answers either.
    await asked(page, MATERIAL_Q);
    await typeIn(page, 'Steel parts');
    await asked(page, 'Weight?');
    await typeIn(page, 'back');
    await asked(page, 'Material?');
    await typeIn(page, 'Cotton bales');
    await typeIn(page, '9 tonnes');
    await asked(page, 'Pickup time?');
    await typeIn(page, 'tomorrow 4 pm');
    await expect(summary(page)).toBeVisible();
    await expect(line(page, 'Material')).toContainText('Cotton bales');
    await expect(line(page, 'Pickup time')).toContainText('4:00 pm');
  });

  test('another date and time can be typed', async ({ page }) => {
    await startBooking(page);
    await chooseRoute(page);
    await asked(page, MATERIAL_Q);
    await typeIn(page, 'Steel parts');
    await typeIn(page, '9 tonnes');
    await asked(page, 'Pickup time?');
    await typeIn(page, `${IST(5)} 4:30 pm`);
    await expect(line(page, 'Pickup time')).toContainText('4:30 pm');
    await expect(line(page, 'Pickup time')).toContainText(String(Number(IST(5).slice(8, 10))));
  });

  test('changes in the card: one card stays, suggestions follow, a refusal is said in the editor, Confirm books the changes', async ({ page, request }) => {
    await pastContractShipment(request);
    await startBooking(page);
    await chooseRoute(page);
    await lastReply(page).getByTestId('assistant-chip').first().click();
    const cards = page.getByTestId('assistant-action-card');
    await expect(cards).toHaveCount(1);
    // The packages follow the weight while they are a suggestion.
    await changeLine(page, 'weight', (e) => e.getByRole('spinbutton', { name: 'Weight' }).fill('8'));
    await expect(line(page, 'Packages')).toHaveCount(0);
    // Once the user sets them, they stay.
    await changeLine(page, 'material', (e) => e.getByRole('spinbutton', { name: 'Packages' }).fill('35'));
    await expect(line(page, 'Packages')).toContainText('35 Drums');
    await expect(line(page, 'Packages').getByTestId('summary-suggested')).toHaveCount(0);
    await changeLine(page, 'weight', (e) => e.getByRole('spinbutton', { name: 'Weight' }).fill('58'));
    await expect(summary(page).getByTestId('summary-error')).toContainText('more than one truck can carry');
    await shot(page, '10-change-refused');
    await summary(page).getByTestId('summary-cancel').click();
    await changeLine(page, 'pickupDate', (e) => e.locator('input[type="datetime-local"]').fill(`${IST(-1)}T10:00`));
    await expect(summary(page).getByTestId('summary-error')).toHaveText('Pickup date must be today or within 60 days.');
    await summary(page).getByTestId('summary-cancel').click();
    await summary(page).getByTestId('summary-add-link').click();
    await summary(page).getByTestId('summary-add').selectOption('notes');
    await summary(page).getByTestId('summary-editor').getByRole('textbox').fill('Gate 2, call before arrival');
    await summary(page).getByTestId('summary-save').click();
    await expect(line(page, 'Notes')).toContainText('Gate 2');
    await summary(page).getByTestId('assistant-switch').click();
    await expect(line(page, 'Carrier search')).toContainText(/Broadcast/);
    await expect(line(page, 'Packages')).toContainText('35 Drums');
    await expect(cards).toHaveCount(1);
    await shot(page, '11-card-changed');
    const made = await tripOf(request, await confirm(page));
    expect(made.materials[0]!.packageQty).toBe(35);
    expect(made.weightTonnes).toBe(8);
    expect(made.sourcingMode).toBe('BROADCAST');
  });

  test('Edit details lets the user pick which answer to change; the new card replaces the old one', async ({ page, request }) => {
    await pastContractShipment(request);
    await startBooking(page);
    await chooseRoute(page);
    await lastReply(page).getByTestId('assistant-chip').first().click();
    await expect(summary(page)).toBeVisible();
    await summary(page).getByRole('button', { name: 'Edit details' }).click();
    await asked(page, 'What would you like to change?');
    await expect(lastReply(page).getByTestId('assistant-chip').first()).toContainText('Pickup:');
    await shot(page, '12-edit-which');
    await choose(page, 'Weight: 16 tonnes');
    await asked(page, 'Weight?');
    await choose(page, '10 tonnes');
    await expect(line(page, 'Weight')).toContainText('10 t');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(1);
    await expect(line(page, 'Material')).toContainText('Rice bran oil');
  });

  test('changing the drop asks for the new route\'s past bookings; a late answer for the old route is ignored', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const puneGoods = `Jute rolls ${uniq()}`;
    await bookPune(anita, r, { materials: [{ name: puneGoods, packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 7 });
    const asks: string[] = [];
    page.on('request', (q) => {
      if (q.url().includes('/assistant/guide/route-templates')) asks.push(decodeURIComponent(new URL(q.url()).searchParams.get('drop') ?? ''));
    });
    await startBooking(page);
    await choose(page, 'Chakan Warehouse, Pune');
    await choose(page, 'Medchal DC, Hyderabad');
    await asked(page, 'Your past trips on this route:');
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: `${puneGoods} · 7 tonnes` })).toBeVisible();
    // Change the drop on the way: the new route is looked up, and the Pune goods are not offered for it.
    await typeIn(page, 'change the drop');
    await choose(page, 'Hosur Plant, Bengaluru');
    await asked(page, 'Material?');
    await expect(replies(page).filter({ hasText: 'Your past trips on this route' })).toHaveCount(1);
    expect(asks).toEqual(['Medchal DC, Hyderabad', 'Hosur Plant, Bengaluru']);
    // And back: the first route's bookings come again, from a new request.
    await typeIn(page, 'change the drop');
    await choose(page, 'Medchal DC, Hyderabad');
    await asked(page, 'Your past trips on this route:');
    expect(asks).toHaveLength(3);
    await shot(page, '13-route-refreshed');
  });
});

test.describe('Fast booking by typing or speaking a sentence', () => {
  test('a sentence with the route, material and time but no weight: the past trips come with the weight question, and keep the user\'s time', async ({ page, request }) => {
    const { trip } = await pastContractShipment(request);
    await openChat(page);
    // The AI understood the route, the material and the time, and asks for the weight (the real model's reply, stubbed).
    const at = `${IST(1)}T16:00`;
    const form = {
      id: 'f1',
      title: 'Booking details',
      fields: [
        { key: 'pickup', label: 'Pickup', kind: 'choice', required: true, value: PICKUP },
        { key: 'drop', label: 'Drop', kind: 'choice', required: true, value: DROP },
        { key: 'material', label: 'Material', kind: 'choice', required: true, value: 'Steel parts' },
        { key: 'weight', label: 'Weight', kind: 'number', required: true, unit: 'tonnes' },
        { key: 'pickupAt', label: 'Pickup date and time', kind: 'datetime', required: true, value: at },
      ],
    };
    const sent: string[] = [];
    await page.route(STREAM_URL, (route) => {
      sent.push(route.request().postDataJSON().message as string);
      const done =
        sent.length === 1
          ? { reply: 'Got it: Chennai to Bengaluru, steel parts, tomorrow 4:00 pm. Just a little more and I will set it up.', trips: [], form }
          : { reply: 'Thanks, I have everything I need.', trips: [] };
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `event: conversation\ndata: ${JSON.stringify({ conversationId: 'c-stub' })}\n\nevent: done\ndata: ${JSON.stringify(done)}\n\n`,
      });
    });
    await typeIn(page, 'Chennai to Bangalore tomorrow 4 pm with steel parts');
    await asked(page, 'Your past trips on this route');
    // The trips of the route and the next missing question (the weight) are one message.
    await asked(page, 'Weight?');
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: '10 tonnes' })).toBeVisible();
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: trip.number })).toBeVisible();
    await shot(page, '16-sentence-trips-and-weight');
    // Tapping a trip fills only what is missing: the user's material and time stay, the weight is the trip's.
    await lastReply(page).getByTestId('assistant-chip').filter({ hasText: trip.number }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toContain('Material: Steel parts');
    expect(sent[1]).toContain(`Pickup date and time: ${at}`);
    expect(sent[1]).toMatch(/Weight: 16 tonnes/);
  });

  test('a spoken "hundred terms of steel" shows as "100 tonnes of steel" in the bubble', async ({ page }) => {
    await page.addInitScript(() => {
      class FakeRecognition {
        lang = '';
        interimResults = false;
        continuous = false;
        onresult: ((e: unknown) => void) | null = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        onspeechend: (() => void) | null = null;
        start() {
          setTimeout(() => {
            const result = Object.assign([{ transcript: 'Chennai to Bangalore tomorrow 4 pm with hundred terms of Steel' }], { isFinal: true });
            this.onresult?.({ resultIndex: 0, results: [result] });
          }, 100);
        }
        stop() {
          setTimeout(() => this.onend?.(), 50);
        }
        abort() {
          this.onend?.();
        }
      }
      (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
    });
    await page.route('**/api/assistant/voice', (route) => route.fulfill({ json: { enabled: false } }));
    await openChat(page);
    await page.getByTestId('assistant-mic').click();
    await expect(page.getByTestId('assistant-voice-interim')).toContainText('hundred terms of Steel');
    await page.getByTestId('assistant-mic-stop').click();
    await expect(userBubbles(page).last()).toContainText('100 tonnes of Steel');
    await expect(userBubbles(page).last()).not.toContainText('terms');
  });
});

const backend = path.join(__dirname, '..', '..', 'backend');
/** Runs a few lines against the test database with the Prisma client. */
const db = (code: string) =>
  execFileSync(process.execPath, ['-e', `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code}})().finally(()=>p.$disconnect())`], {
    cwd: backend,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString();

test.describe('Fast booking without history', () => {
  test('a new shipper is asked the same questions with no route suggestions, in the chat and on the page', async ({ page, request }) => {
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
      expect((await api.post('/addresses', { ...LOC, name, city, line1: 'Test road', kind: 'BOTH' })).status()).toBe(201);
    expect(((await (await api.get('/bookings/recent')).json()) as { recent: unknown[] }).recent).toEqual([]);

    await startBooking(page, fresh);
    // The places, recent ones first (none yet), and no suggestions for a route with no history.
    await expect(lastReply(page).getByTestId('assistant-chip').first()).toBeVisible();
    await shot(page, '14-no-history-pickup');
    await choose(page, 'Fresh Plant, Madurai');
    await choose(page, 'Fresh DC, Trichy');
    await asked(page, 'Material?');
    await expect(panel(page)).not.toContainText('past trips');
    await shot(page, '15-no-history-material');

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

const NEW_ADDRESS = (page: Page) => lastReply(page).getByTestId('assistant-new-address');
/** No typing box under a question: only its text, the choices and More options. Typing is the composer's job. */
/** The pickup time question: no suggestion chips, no More options, ONE date and time input (tomorrow 9:00, nothing earlier than now) with a Done button. */
async function onlyPicker(page: Page) {
  const q = lastReply(page);
  await expect(q.getByTestId('assistant-chip')).toHaveCount(0);
  await expect(q.getByTestId('assistant-more')).toHaveCount(0);
  await expect(q.locator('input, select, textarea')).toHaveCount(1);
  const box = q.getByLabel('Pickup date and time');
  await expect(box).toHaveAttribute('type', 'datetime-local');
  await expect(box).toHaveValue(`${IST(1)}T09:00`);
  expect(((await box.getAttribute('min')) ?? '') >= IST(0)).toBe(true);
  await expect(q.getByTestId('assistant-picker-ok')).toBeEnabled();
}
async function noBoxes(page: Page) {
  await expect(lastReply(page).locator('input, select, textarea')).toHaveCount(0);
  await expect(lastReply(page).getByText(/Other place…|Other…|Another date and time/)).toHaveCount(0);
}
const placeholder = (page: Page) => page.getByTestId('assistant-input').getAttribute('placeholder');

test.describe('Fast booking: typed answers go in the composer, which says what to type', () => {
  test('each question has no box of its own, and the composer placeholder follows the question', async ({ page }) => {
    await startBooking(page);
    await noBoxes(page);
    expect(await placeholder(page)).toBe('Type a place or city');
    await shot(page, '21-place-question');
    await chooseRoute(page);
    await asked(page, MATERIAL_Q);
    await noBoxes(page);
    expect(await placeholder(page)).toBe('Type the material');
    await typeIn(page, 'Steel parts');
    await asked(page, 'Weight?');
    await noBoxes(page);
    expect(await placeholder(page)).toBe('Type the weight, e.g. 12 tonnes');
    await typeIn(page, '9 tonnes');
    await asked(page, 'Pickup time?');
    await onlyPicker(page);
    expect(await placeholder(page)).toBe('Type a date and time, e.g. tomorrow 4 pm');
    await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
    await expect(summary(page)).toBeVisible();
    expect(await placeholder(page)).toBe('Message');
  });

  test('typed material, then the weight in kg: the answers book as typed', async ({ page, request }) => {
    await startBooking(page);
    await chooseRoute(page);
    await asked(page, MATERIAL_Q);
    await typeIn(page, 'Copper wire');
    await expect(userBubbles(page).last()).toContainText('Copper wire');
    await asked(page, 'Weight?');
    await shot(page, '25-weight-question');
    await typeIn(page, '7500 kg');
    await asked(page, 'Pickup time?');
    await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
    await expect(line(page, 'Material')).toContainText('Copper wire');
    const made = await tripOf(request, await confirm(page));
    expect(made.materials[0]!.name).toBe('Copper wire');
    expect(made.weightTonnes).toBe(7.5);
  });

  test('a typed weight over the limit is refused in the chat, in its own unit', async ({ page }) => {
    await startBooking(page);
    await chooseRoute(page);
    await asked(page, MATERIAL_Q);
    await typeIn(page, 'Steel parts');
    await asked(page, 'Weight?');
    await typeIn(page, '61000 kg');
    await expect(lastReply(page)).toContainText(/at most 60,000 kg|60,000/);
    await shot(page, '30-weight-limit');
    await typeIn(page, '12.5 tonnes');
    await asked(page, 'Pickup time?');
  });

  test('typed "tomorrow 4 pm" is the pickup time; a past time is refused in the chat', async ({ page }) => {
    await startBooking(page);
    await chooseRoute(page);
    await asked(page, MATERIAL_Q);
    await typeIn(page, 'Steel parts');
    await typeIn(page, '9 tonnes');
    await asked(page, 'Pickup time?');
    await typeIn(page, 'today 12:01 am');
    await expect(lastReply(page)).toContainText(/passed|past|already/i);
    await shot(page, '31-time-refused');
    await typeIn(page, 'tomorrow 4 pm');
    await expect(line(page, 'Pickup time')).toContainText('4:00 pm');
  });

  test('a typed place: one saved match answers, several are offered as taps', async ({ page, request }) => {
    const tag = uniq().toLowerCase().replace(/[^a-z0-9]/g, '');
    const anita = await asUser(request, USERS.shipperHead);
    const city = `Karur${tag}`;
    const one = `Hub K ${tag}`;
    const hubs = [`Hub S1 ${tag}`, `Hub S2 ${tag}`];
    expect((await anita.post('/addresses', { ...LOC, name: one, city, line1: '1 Main road', kind: 'BOTH' })).status()).toBe(201);
    for (const name of hubs) expect((await anita.post('/addresses', { ...LOC, name, city: `Salem${tag}`, line1: '2 Main road', kind: 'DROP' })).status()).toBe(201);
    await startBooking(page);
    await typeIn(page, city.toLowerCase());
    await expect(userBubbles(page).last()).toContainText(city.toLowerCase());
    await asked(page, 'Drop to?');
    await typeIn(page, `salem${tag}`);
    await asked(page, /I found 2 places.*Which one\?/);
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: hubs[0]! })).toBeVisible();
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: hubs[1]! })).toBeVisible();
    await shot(page, '22-place-several');
    await choose(page, `${hubs[1]}, Salem${tag}`);
    await expect(userBubbles(page).last()).toContainText(hubs[1]!);
    await asked(page, 'Material?');
  });

  test('a typed place with no match: Add as a new address (prefilled), the server\'s words beside the fields, then the booking finishes with it', async ({ page, request }) => {
    const tag = uniq();
    const name = `Zed Yard ${tag}`;
    await startBooking(page);
    await typeIn(page, name);
    await asked(page, `No saved address matches “${name}”.`);
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: 'Try another name' })).toBeVisible();
    await choose(page, 'Add as a new address');
    await expect(NEW_ADDRESS(page)).toBeVisible();
    await expect(NEW_ADDRESS(page).getByLabel('Name')).toHaveValue(name);
    // Empty fields are said beside the field.
    await NEW_ADDRESS(page).getByTestId('new-address-save').click();
    await expect(NEW_ADDRESS(page).getByTestId('new-address-city-error')).toHaveText('Enter the city.');
    await expect(NEW_ADDRESS(page).getByTestId('new-address-line1-error')).toHaveText('Enter the street.');
    // The server's own refusal (a name already used) shows beside its field too.
    await NEW_ADDRESS(page).getByLabel('Name').fill('Ambattur DC');
    await NEW_ADDRESS(page).getByLabel('City').fill('Chennai');
    await NEW_ADDRESS(page).getByLabel('Street').fill('SIPCOT Phase 1');
    await NEW_ADDRESS(page).getByLabel('Company').fill('Zed Traders');
    await NEW_ADDRESS(page).getByLabel('State').selectOption('Tamil Nadu');
    await NEW_ADDRESS(page).getByLabel('PIN code').fill('600058');
    await NEW_ADDRESS(page).getByTestId('new-address-save').click();
    await expect(NEW_ADDRESS(page).getByTestId('new-address-name-error')).toContainText('already used');
    await shot(page, '24-new-address-errors');
    await NEW_ADDRESS(page).getByLabel('Name').fill(name);
    await shot(page, '23-new-address');
    await NEW_ADDRESS(page).getByTestId('new-address-save').click();
    // The booking continues with the new place as the pickup.
    await asked(page, 'Drop to?');
    await expect(userBubbles(page).last()).toContainText(`${name}, Chennai`);
    await choose(page, DROP);
    await asked(page, 'Material?');
    await typeIn(page, 'Steel parts');
    await typeIn(page, '9 tonnes');
    await asked(page, 'Pickup time?');
    await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
    await expect(line(page, 'Pickup')).toContainText(`${name}, Chennai`);
    const number = await confirm(page);
    // It was saved with the existing addresses API, for the pickup side.
    const anita = await asUser(request, USERS.shipperHead);
    const saved = ((await (await anita.get('/addresses')).json()) as { addresses: { name: string; city: string; line1: string; kind: string }[] }).addresses.filter((a) => a.name === name);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ city: 'Chennai', line1: 'SIPCOT Phase 1', kind: 'PICKUP' });
    expect((await tripOf(request, number)).number).toBe(number);
  });

  test('one pickup line with the day and time; tapping it changes both; no Suggested tags; Add a detail is a small link', async ({ page, request }) => {
    await startBooking(page);
    await chooseRoute(page);
    await asked(page, MATERIAL_Q);
    await typeIn(page, 'Steel parts');
    await typeIn(page, '9 tonnes');
    await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
    await expect(summary(page)).toBeVisible();
    // One line for the pickup day and time, in words; no separate "Reporting at", no "(default time)".
    await expect(line(page, 'Reporting at')).toHaveCount(0);
    await expect(line(page, 'Pickup date')).toHaveCount(0);
    await expect(line(page, 'Pickup time')).toContainText(/^Pickup time: \w{3}, \d{1,2} \w{3}, \d{1,2}:\d\d [ap]m$/);
    await expect(summary(page)).not.toContainText(/default time|Suggested/);
    await expect(summary(page).getByTestId('summary-suggested')).toHaveCount(0);
    // Add a detail: a small link first; the list opens only when it is tapped.
    await expect(summary(page).getByTestId('summary-add')).toHaveCount(0);
    const link = summary(page).getByTestId('summary-add-link');
    await expect(link).toHaveText('Add a detail (budget, notes…)');
    expect((await link.boundingBox())!.height).toBeLessThan(40);
    await link.click();
    await expect(summary(page).getByTestId('summary-add')).toBeVisible();
    await summary(page).getByTestId('summary-add').selectOption('notes');
    await summary(page).getByTestId('summary-cancel').click();
    // One editor for the day and the time: both are saved.
    const day = IST(3);
    await changeLine(page, 'pickupDate', (e) => e.locator('input[type="datetime-local"]').fill(`${day}T15:30`));
    await expect(line(page, 'Pickup time')).toContainText('3:30 pm');
    await expect(line(page, 'Pickup time')).toContainText(String(Number(day.slice(8, 10))));
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(1);
    await shot(page, '26-card-clean');
    const made = await tripOf(request, await confirm(page));
    expect(made.pickupDate.slice(0, 10)).toBe(day);
    expect(new Date(made.reportingAt).getTime()).toBe(Date.parse(`${day}T15:30:00+05:30`));
  });

  test('each carrier is one short line, and only a warning adds a second line in the warning colour', async ({ page, request }) => {
    await pastContractShipment(request);
    // The real card, with one carrier given a review warning (what the server sends for late pickups).
    await page.route('**/api/assistant/guide/booking', async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      const first = body.action?.select?.options?.[0];
      if (first) {
        first.warn = true;
        first.note = 'Late for pickup on 2 of the last 3 trips';
        body.action.select.options[1] = { id: 'x-calm', name: 'Calm Carriers', detail: '₹41,000 · contract rate · 2 day transit', note: 'No trips with you yet', warn: false, selected: true };
      }
      await route.fulfill({ response: res, json: body });
    });
    await startBooking(page);
    await chooseRoute(page);
    await asked(page, MATERIAL_Q);
    await typeIn(page, 'Steel parts');
    await typeIn(page, '9 tonnes');
    await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
    await expect(summary(page)).toBeVisible();
    const rows = summary(page).getByTestId('assistant-carrier-option');
    await expect(rows).toHaveCount(3);
    // Name and rate on one line; contract rate, transit days and "no trips yet" are not shown.
    await expect(rows.nth(1)).toHaveText('Calm Carriers · ₹41,000');
    await expect(carriers(page)).not.toContainText(/contract rate|day transit|No trips with you yet/);
    await expect(rows.nth(1).getByTestId('assistant-carrier-warning')).toHaveCount(0);
    // The warning is a short second line, in the warning colour.
    const warn = rows.first().getByTestId('assistant-carrier-warning');
    await expect(warn).toContainText('Late for pickup on 2 of the last 3 trips');
    expect(await warn.evaluate((e) => getComputedStyle(e).display)).toBe('block');
    expect(await warn.evaluate((e) => getComputedStyle(e).color)).toBe('rgb(180, 83, 9)');
    await shot(page, '27-card-carrier-warning');
  });
  test('the sentence above the card matches the carrier list below it', async ({ page, request }) => {
    await pastContractShipment(request);
    await startBooking(page);
    await chooseRoute(page);
    await asked(page, MATERIAL_Q);
    await typeIn(page, 'Steel parts');
    await typeIn(page, '9 tonnes');
    await lastReply(page).getByTestId('assistant-picker-ok').click();
    await expect(summary(page)).toBeVisible();
    const n = await summary(page).getByTestId('assistant-carrier-option').count();
    const lead = lastReply(page);
    await expect(lead).toContainText("I'll ask 1 carrier");
    // More than one carrier to choose from: the sentence says how many are free, the same number as the list.
    if (n > 1) await expect(lead).toContainText(`${n} carriers are free that day: choose one below`);
    else await expect(lead).not.toContainText('are free that day');
  });
});

test.describe('Fast booking: Confirm books once, failures and the carriers asked', () => {
  const CONFIRM = '**/api/assistant/actions/*/confirm';

  /** Anita's trips, all days. The suite runs one test at a time, so a difference is what this chat booked. */
  async function tripCount(request: import('@playwright/test').APIRequestContext) {
    const anita = await asUser(request, USERS.shipperHead);
    return ((await (await anita.get('/trips?days=0')).json()) as { total: number }).total;
  }
  /** The five answers up to the card, on the seed lane with three contract carriers. */
  async function toCard(page: Page) {
    await startBooking(page);
    await chooseRoute(page);
    await answerRest(page, { material: `Steel parts ${uniq()}`, weight: '9 tonnes' });
    await expect(summary(page)).toHaveAttribute('data-status', 'PENDING');
  }
  const confirmButton = (page: Page) => summary(page).getByTestId('assistant-action-confirm');

  test.describe('on purpose failures', () => {
    // The browser logs the failures this block makes as console errors.
    test.use({ allowedConsole: /status of 500|net::ERR|Failed to load resource/ });

    test('Confirm fails with a 500: it is said, nothing is booked, and Try again books exactly once', async ({ page, request }) => {
      let calls = 0;
      await page.route(CONFIRM, async (route) => {
        calls += 1;
        if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Something broke' }) });
        return route.continue();
      });
      const before = await tripCount(request);
      await toCard(page);
      expect(await tripCount(request)).toBe(before); // nothing exists before Confirm
      await confirmButton(page).click();
      const alert = summary(page).getByTestId('assistant-action-error');
      await expect(alert).toContainText("That didn't go through. Please try once more.");
      await expect(summary(page)).toHaveAttribute('data-status', 'PENDING');
      expect(await tripCount(request)).toBe(before);
      await alert.getByRole('button', { name: 'Try again' }).click();
      await expect(summary(page)).toHaveAttribute('data-status', 'CONFIRMED');
      expect(calls).toBe(2);
      expect(await tripCount(request)).toBe(before + 1);
    });

    test('the answer is lost after the server booked: Try again shows that booking, and there is one', async ({ page, request }) => {
      let calls = 0;
      await page.route(CONFIRM, async (route) => {
        calls += 1;
        if (calls === 1) {
          await route.fetch(); // the server books it ...
          return route.abort('failed'); // ... but the answer never reaches the browser
        }
        return route.continue();
      });
      const before = await tripCount(request);
      await toCard(page);
      await confirmButton(page).click();
      const alert = summary(page).getByTestId('assistant-action-error');
      await expect(alert).toBeVisible();
      expect(await tripCount(request)).toBe(before + 1);
      await alert.getByRole('button', { name: 'Try again' }).click();
      await expect(summary(page)).toHaveAttribute('data-status', 'CONFIRMED');
      await expect(summary(page).getByTestId('assistant-action-result')).toContainText(/SH-\d+/);
      const number = /SH-\d+/.exec((await summary(page).getByTestId('assistant-action-result').textContent()) ?? '')![0];
      expect((await tripOf(request, number)).number).toBe(number);
      expect(await tripCount(request)).toBe(before + 1);
      expect(calls).toBe(2);
    });

    test('preparing the card fails: the answers are kept and Try again prepares it without asking them again', async ({ page, request }) => {
      let calls = 0;
      await page.route('**/api/assistant/guide/booking', async (route) => {
        calls += 1;
        if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Down for a moment' }) });
        return route.continue();
      });
      const before = await tripCount(request);
      await startBooking(page);
      await chooseRoute(page);
      await answerRest(page, { material: 'Cotton bales', weight: '9 tonnes' });
      await asked(page, 'Shall I try again?');
      await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
      expect(await tripCount(request)).toBe(before);
      await choose(page, 'Try again');
      await expect(line(page, 'Material')).toContainText('Cotton bales');
      await expect(line(page, 'Weight')).toContainText('9 t');
      expect(calls).toBe(2);
      for (const q of ['Pickup from?', 'Drop to?', 'Pickup time?']) await expect(replies(page).filter({ hasText: q })).toHaveCount(1);
    });
  });

  test('a double click on Confirm books once', async ({ page, request }) => {
    let calls = 0;
    await page.route(CONFIRM, async (route) => {
      calls += 1;
      await route.continue();
    });
    const before = await tripCount(request);
    await toCard(page);
    await confirmButton(page).dblclick();
    await expect(summary(page)).toHaveAttribute('data-status', 'CONFIRMED');
    expect(calls).toBe(1);
    expect(await tripCount(request)).toBe(before + 1);
  });

  /** Confirms, then says which of the two carrier companies with a login can open the shipment. */
  async function askedCarriers(page: Page, request: import('@playwright/test').APIRequestContext) {
    const number = await confirm(page);
    const anita = await asUser(request, USERS.shipperHead);
    const list = (await (await anita.get(`/trips?q=${number}`)).json()) as { trips: { id: string; number: string }[] };
    const id = list.trips.find((t) => t.number === number)!.id;
    const status = async (user: typeof USERS.carrier) => (await (await asUser(request, user)).get(`/carrier/loads/${id}`)).status();
    return { kaveri: await status(USERS.carrier), northstar: await status(USERS.otherCarrier) };
  }
  const box = (page: Page, name: string) => carriers(page).getByTestId('assistant-carrier-option').filter({ hasText: name }).locator('input');

  test('Contract: the offer goes to the one carrier picked on the card, and to no other', async ({ page, request }) => {
    await toCard(page);
    await expect(box(page, 'Kaveri Roadlines')).not.toBeChecked(); // not the one offered by default
    await box(page, 'Kaveri Roadlines').check();
    await expect(carriers(page).locator('input:checked')).toHaveCount(1);
    expect(await askedCarriers(page, request)).toEqual({ kaveri: 200, northstar: 404 });
  });

  test('Broadcast: a carrier unticked on the card is not asked; the ticked ones are', async ({ page, request }) => {
    await toCard(page);
    await summary(page).getByTestId('assistant-switch').click();
    await expect(line(page, 'Carrier search')).toContainText(/Broadcast/);
    await expect(box(page, 'NorthStar')).toBeChecked();
    await box(page, 'NorthStar').uncheck();
    await expect(box(page, 'Kaveri Roadlines')).toBeChecked();
    expect(await askedCarriers(page, request)).toEqual({ kaveri: 200, northstar: 404 });
  });
});
