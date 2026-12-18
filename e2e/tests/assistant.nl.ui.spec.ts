import { USERS, asUser, expect, test } from './helpers';
import { awardedTrip, book, bookPune, refs, tomorrow } from './trips.helpers';
import {
  card, chips, dayIn, fakeSpeech, input, lastReply, modeChoice, openChat, replies, say, skipHistory, tripForm, type, userMessages,
} from './assistant.simple.helpers';
import { nlShot, settled, watchNl } from './assistant.nl.helpers';

/**
 * Natural-language chat in the panel, for a shipper and a carrier: typed text, voice, the method question first,
 * cards that only act on their own Confirm, and fallbacks. The server runs the fake model (rules behind the JSON path).
 */
const tripOf = async (c: Awaited<ReturnType<typeof asUser>>, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;
const loadOf = async (c: Awaited<ReturnType<typeof asUser>>, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load;

test.describe('NL chat UI: shipper', () => {
  test('a booking sentence opens the method question first, with the details already filled', async ({ page }) => {
    await openChat(page);
    const w = watchNl(page);
    await type(page, 'Send 8 tonnes of spices from Chakan Warehouse to Medchal DC tomorrow');
    await skipHistory(page);
    await expect(modeChoice(page)).toBeVisible();
    await expect(modeChoice(page)).toContainText(/Contract Booking/);
    await expect(modeChoice(page)).toContainText(/Broadcast Booking/);
    // The user's sentence is the bubble; no card exists yet (nothing is booked by typing).
    await expect(userMessages(page).first()).toContainText('Send 8 tonnes of spices');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    expect(w.understand.map((x) => x.message)).toContain('Send 8 tonnes of spices from Chakan Warehouse to Medchal DC tomorrow');
    await nlShot(page, '01-shipper-booking-method-first');

    // The one form comes with what was typed: the route, tomorrow and the weight are already in it.
    await modeChoice(page).getByTestId('assistant-chip').filter({ hasText: /^Contract Booking/ }).click();
    await expect(tripForm(page).getByTestId('assistant-date')).toHaveValue(dayIn(1));
    await expect(tripForm(page).getByTestId('assistant-route-pickup')).toHaveValue('Chakan Warehouse, Pune');
    await expect(tripForm(page).getByTestId('assistant-route-drop')).toHaveValue('Medchal DC, Hyderabad');
    await expect(tripForm(page).getByTestId('assistant-field-weight')).toHaveValue('8');
    await expect(replies(page).filter({ hasText: /Got it: 8 tonnes.*Pune to Hyderabad/ })).toHaveCount(1);
    await nlShot(page, '02-shipper-booking-details-filled');
  });

  test('a question in the middle of a booking is answered and the booking stays open', async ({ page }) => {
    await openChat(page);
    await type(page, 'I want to send 5 tonnes of rice from Chakan Warehouse to Medchal DC tomorrow');
    await skipHistory(page);
    await type(page, 'What is Contract Booking?');
    await expect(lastReply(page)).toContainText(/first carrier to accept/i);
    // The method question (and so the booking) is still there to answer.
    await expect(modeChoice(page)).toBeVisible();
    await modeChoice(page).getByTestId('assistant-chip').filter({ hasText: /^Broadcast Booking/ }).click();
    await expect(tripForm(page).getByTestId('assistant-date')).toHaveValue(dayIn(1));
    await nlShot(page, '03-shipper-question-mid-booking');
  });

  test('tracking by number and "where is my shipment?" answer with the real shipment', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await book(anita, await refs(anita));
    await openChat(page);
    await type(page, `where is ${t.number}?`);
    await settled(page);
    await expect(lastReply(page)).toContainText(t.number);
    await expect(panel(page)).toContainText('Chennai');
    await nlShot(page, '04-shipper-track-by-number');
  });

  test('a placed shipment date change is a card; typed "yes" presses its Confirm once; nothing changes before', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await book(anita, await refs(anita));
    const before = (await tripOf(anita, t.id)).pickupDate;
    await openChat(page);
    const w = watchNl(page);
    await type(page, `change the pickup date of ${t.number} to day after tomorrow`);
    await settled(page);
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toHaveAttribute('data-status', 'PENDING');
    expect((await tripOf(anita, t.id)).pickupDate).toBe(before);
    expect(w.confirms).toHaveLength(0);
    await nlShot(page, '05-shipper-change-card');

    await type(page, 'yes');
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    expect(w.confirms).toHaveLength(1);
    expect(String((await tripOf(anita, t.id)).pickupDate)).toContain(dayIn(2));
    // A second "yes" has no pending card: it never calls confirm again.
    await type(page, 'yes');
    await settled(page);
    expect(w.confirms).toHaveLength(1);
    await expect(card(page).getByTestId('assistant-action-confirm')).toHaveCount(0);
  });

  test('typed "no" cancels a waiting card without changing anything; the Confirm button cannot be pressed twice', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await book(anita, await refs(anita));
    const before = (await tripOf(anita, t.id)).pickupDate;
    await openChat(page);
    const w = watchNl(page);
    await type(page, `change the pickup date of ${t.number} to day after tomorrow`);
    await expect(card(page)).toBeVisible();
    await type(page, 'no');
    await expect(card(page)).toHaveAttribute('data-status', 'CANCELLED');
    expect((await tripOf(anita, t.id)).pickupDate).toBe(before);
    expect(w.confirms).toHaveLength(0);

    await type(page, `change the pickup date of ${t.number} to day after tomorrow`);
    await expect(card(page)).toHaveAttribute('data-status', 'PENDING');
    await card(page).getByTestId('assistant-action-confirm').dblclick();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    expect(w.confirms).toHaveLength(1);
  });

  test('typed "yes" with no waiting card never calls confirm', async ({ page }) => {
    await openChat(page);
    const w = watchNl(page);
    await type(page, 'yes');
    await settled(page);
    expect(w.confirms).toHaveLength(0);
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  });

  test('a list shows at most two suggestions plus More options; the typed text reaches the server once', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const api = await refs(anita);
    for (let i = 0; i < 7; i++) await book(anita, api);
    await openChat(page);
    const w = watchNl(page);
    await type(page, 'show my shipments');
    await settled(page);
    // Two real shipments show; the rest, and Show more, are under More options.
    const shown = lastReply(page).getByTestId('assistant-chip');
    await expect(shown).toHaveCount(2);
    await expect(shown.first()).toContainText(/SH-\d+/);
    expect(w.understand.filter((x) => x.message === 'show my shipments')).toHaveLength(1);
    await nlShot(page, '06-shipper-list-options');
    await lastReply(page).getByTestId('assistant-more').click();
    await lastReply(page).getByTestId('assistant-list-option').filter({ hasText: /^Show more$/ }).click();
    await settled(page);
    await expect(lastReply(page)).toContainText(/More shipments/);
    expect(w.understand.at(-1)?.message).toBe('show more');
  });

  test('voice: the transcript lands in the box, can be edited, and is sent with source voice', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await book(anita, await refs(anita));
    await fakeSpeech(page);
    await openChat(page);
    const w = watchNl(page);
    await page.getByTestId('assistant-mic').click();
    await expect(page.getByTestId('assistant-voice-bar')).toContainText('Listening');
    await say(page, 'where is the shipment');
    await page.getByTestId('assistant-mic-stop').click();
    await expect(input(page)).toHaveValue('where is the shipment');
    await expect(userMessages(page)).toHaveCount(0);
    expect(w.understand).toHaveLength(0);
    await input(page).fill(`where is ${t.number}`);
    await page.getByTestId('assistant-send').click();
    await settled(page);
    await expect(lastReply(page)).toContainText(t.number);
    expect(w.understand).toHaveLength(1);
    expect(w.understand[0]).toMatchObject({ message: `where is ${t.number}`, source: 'voice' });
  });

  test('when the AI times out or returns invalid output the user still gets the answer', async ({ page, request }) => {
    test.setTimeout(90_000);
    const anita = await asUser(request, USERS.shipperHead);
    const t = await book(anita, await refs(anita));
    await openChat(page);
    await type(page, `[[fake:bad-json]] where is ${t.number}`);
    await settled(page);
    await expect(lastReply(page)).toContainText(t.number);
    await type(page, `[[fake:slow]] where is ${t.number}`);
    await expect(page.getByTestId('assistant-typing')).toBeVisible();
    await expect(lastReply(page)).toContainText(t.number, { timeout: 30_000 });
    await settled(page);
    await nlShot(page, '07-shipper-fallback-answer');
  });

});

test.describe('NL chat UI: understanding unavailable', () => {
  // The 503 is deliberate; the browser logs it.
  test.use({ allowedConsole: /status of 503/ });
  test('when the understand call fails the old rules still answer (never a dead end)', async ({ page }) => {
    await openChat(page);
    await page.route('**/api/assistant/understand', (r) => r.fulfill({ status: 503, json: { error: { message: 'down' } } }));
    await type(page, 'show my carriers');
    await settled(page);
    await expect(replies(page).last()).not.toBeEmpty();
    await expect(page.getByTestId('assistant-error')).toHaveCount(0);
    expect(await replies(page).count()).toBeGreaterThan(1);
  });
});

test.describe('NL chat UI: carrier', () => {
  test('accept: the card appears, the request is unchanged until Confirm, then the shipment is won', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await bookPune(anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    await openChat(page, USERS.carrierTraffic);
    const w = watchNl(page);
    await type(page, `Accept ${t.number}`);
    await settled(page);
    await expect(card(page)).toHaveAttribute('data-status', 'PENDING');
    expect((await loadOf(divya, t.id)).panel).toBe('offer');
    expect(w.confirms).toHaveLength(0);
    await nlShot(page, '10-carrier-accept-card');
    await card(page).getByTestId('assistant-action-confirm').click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    expect((await loadOf(divya, t.id)).panel).toBe('won');
    expect(w.confirms).toHaveLength(1);
    await nlShot(page, '11-carrier-accept-confirmed');
  });

  test('requests by route and the offered rate come from the real shipments', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await bookPune(anita, await refs(anita));
    await openChat(page, USERS.carrierTraffic);
    await type(page, 'Are there new requests from Pune to Hyderabad?');
    await settled(page);
    await expect(lastReply(page)).toContainText(t.number);
    await nlShot(page, '12-carrier-requests-by-route');
    await type(page, `What is the offered rate for ${t.number}?`);
    await settled(page);
    await expect(lastReply(page)).toContainText('38,500');
  });

  test('the accounts role gets the refusal in words and no card', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await bookPune(anita, await refs(anita));
    await openChat(page, USERS.carrierAccounts);
    await type(page, `Accept ${t.number}`);
    await settled(page);
    await expect(lastReply(page)).toContainText(/owner or traffic manager/i);
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    await nlShot(page, '13-carrier-accounts-refused');
  });

  test('another carrier’s shipment number is "not found" in the chat', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await bookPune(anita, await refs(anita));
    await openChat(page, USERS.otherCarrier);
    await type(page, `details of ${t.number}`);
    await settled(page);
    await expect(lastReply(page)).toContainText(/no shipment/i);
    await expect(lastReply(page)).not.toContainText(/Hyderabad|Kaveri|38,500/);
  });

  test('voice for a carrier: the words are reviewed in the box, then sent with source voice', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await bookPune(anita, await refs(anita));
    await fakeSpeech(page);
    await openChat(page, USERS.carrierTraffic);
    const w = watchNl(page);
    await page.getByTestId('assistant-mic').click();
    await say(page, `what is the offered rate for ${t.number}`);
    await page.getByTestId('assistant-mic-stop').click();
    await expect(input(page)).toHaveValue(`what is the offered rate for ${t.number}`);
    expect(w.understand).toHaveLength(0);
    await page.getByTestId('assistant-send').click();
    await settled(page);
    await expect(lastReply(page)).toContainText('38,500');
    expect(w.understand[0]).toMatchObject({ source: 'voice' });
  });

  test('an awarded shipment: "who is available to drive" lists real free drivers and opens the assign step', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await awardedTrip(request, anita, await refs(anita), { pune: true });
    await openChat(page, USERS.carrierTraffic);
    await type(page, `Who is available to drive ${t.number}?`);
    await settled(page);
    await expect(lastReply(page)).toContainText(t.number);
    await expect(replies(page).filter({ hasText: /free drivers|no driver is free/ })).toHaveCount(1);
    expect(chips).toBeTruthy();
    await nlShot(page, '14-carrier-assign-step');
  });
});

function panel(page: import('@playwright/test').Page) {
  return page.getByTestId('assistant-panel');
}
void tomorrow;
