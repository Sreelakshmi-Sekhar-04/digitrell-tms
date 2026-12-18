import { USERS, asUser, expect, test } from './helpers';
import {
  LANE_A, LANE_B, allTripForms, bookToCard, card, cardLine, changeTruck, chips, choose, chooseMode, beginBooking, clickBook, confirmCard, dayIn, failSpeech,
  fakeSpeech, fillTrip, freshShipper, skipHistory, input, lastReply, modeChoice, openChat, panel, pastShipment, replies, say, tripCount, tripForm,
  type, userMessages,
} from './assistant.simple.helpers';
import { world } from './assistant.booking-steps.helpers';
import { captureFlow } from './assistant.simple.screens';
import { book, carrierAccepts, refs } from './trips.helpers';

/**
 * The simple booking flow of the chat assistant (shipper): Book a shipment -> "How would you like to book your shipment?"
 * (Contract / Broadcast) -> ONE trip form (pickup and drop, date and time slot, goods, packages and weight) with one Continue ->
 * review card (the first truck that fits is assigned, and can be changed there) -> Confirm. Typed and spoken requests enter the same flow. Nothing is booked before Confirm.
 * Anita (Sunrise Foods) books; the no-history cases use a fresh company made for the test.
 */
const MODE_TEXT = 'How would you like to book your shipment?';
const HISTORY_TEXT = 'Based on your previous shipments, would you like to repeat one of these?';

test.describe('Booking entry: click, typed and spoken requests all start the same flow', () => {
  test('a user without history goes straight to the mode choice from the Book a shipment click', async ({ page, request }) => {
    const user = await freshShipper(request);
    await openChat(page, user);
    await clickBook(page);
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    // No repeat question first, and no empty suggestions.
    await expect(panel(page)).not.toContainText(HISTORY_TEXT);
    await expect(panel(page)).not.toContainText('Repeat');
    await expect(modeChoice(page).getByTestId('assistant-chip')).toHaveText(['Contract Booking', 'Broadcast Booking']);
    await expect(replies(page)).toHaveCount(2);
  });

  test('a user with history first gets one message with the suggestions, then the mode choice', async ({ page, request }) => {
    const past = await pastShipment(request);
    await openChat(page);
    await clickBook(page);
    await expect(lastReply(page)).toContainText(HISTORY_TEXT);
    // The latest shipment as a card, and New shipment; nothing else piled on top.
    await expect(chips(page).first()).toContainText(/SH-\d+/);
    await expect(chips(page).filter({ hasText: 'New shipment' })).toHaveCount(1);
    expect(await chips(page).count()).toBeLessThanOrEqual(2);
    await expect(panel(page)).not.toContainText(MODE_TEXT);
    await choose(page, 'New shipment');
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    // Repeating the latest shipment is also one tap: the review card follows (the shipment is checked again before it).
    await page.getByTestId('assistant-new-chat').click();
    await clickBook(page);
    await expect(lastReply(page)).toContainText(HISTORY_TEXT);
    await expect(chips(page).first()).toContainText(/SH-\d+/);
    expect(past.number).toMatch(/SH-\d+/);
  });

  test('a typed booking request opens the same mode choice', async ({ page, request }) => {
    const user = await freshShipper(request);
    await openChat(page, user);
    await type(page, 'I want to book a shipment');
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    await expect(modeChoice(page)).toBeVisible();
    await expect(userMessages(page).last()).toContainText('I want to book a shipment');
  });

  test('a typed request from a user with history goes through the history message first', async ({ page, request }) => {
    await pastShipment(request);
    await openChat(page);
    await type(page, 'book a shipment');
    await expect(lastReply(page)).toContainText(HISTORY_TEXT);
  });

  test('a spoken booking request lands in the box, can be edited, and Send starts the same flow', async ({ page, request }) => {
    const user = await freshShipper(request);
    await fakeSpeech(page);
    await openChat(page, user);
    await page.getByTestId('assistant-mic').click();
    await expect(page.getByTestId('assistant-voice-bar')).toContainText('Listening');
    await say(page, 'i want to book a shipmen', false);
    await expect(page.getByTestId('assistant-voice-interim')).toContainText('book a shipmen');
    await say(page, 'i want to book a shipmen');
    await page.getByTestId('assistant-mic-stop').click();
    // The words are in the box, not sent: nothing happened in the chat yet.
    await expect(input(page)).toHaveValue('i want to book a shipmen');
    await expect(userMessages(page)).toHaveCount(0);
    await expect(panel(page)).not.toContainText(MODE_TEXT);
    // The user fixes the words, then sends.
    await input(page).fill('I want to book a shipment');
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    await expect(userMessages(page)).toHaveCount(1);
  });
});

test.describe('Recommendations: few layers, no loops, no duplicates', () => {
  test('the one form is reached directly: mode, then every input at once, with the saved addresses as suggestions', async ({ page, request }) => {
    const user = await freshShipper(request);
    await openChat(page, user);
    await clickBook(page);
    await chooseMode(page, 'Broadcast');
    const g = tripForm(page);
    // Every input is visible at once, not behind More options or a second step, and there is no truck field.
    for (const id of ['assistant-route-pickup', 'assistant-route-drop', 'assistant-date', 'assistant-field-material', 'assistant-field-packageQty', 'assistant-field-packageUnit', 'assistant-field-weight', 'assistant-field-weightUnit'])
      await expect(g.getByTestId(id), id).toBeVisible();
    await expect(g.getByTestId('assistant-slot').first()).toBeVisible();
    await expect(g.getByTestId('assistant-field-truckType')).toHaveCount(0);
    await expect(lastReply(page).getByTestId('assistant-more')).toHaveCount(0);
    // The saved addresses are offered as suggestions in the inputs, each once.
    const list = await g.locator('datalist').first().locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(list).toEqual(expect.arrayContaining(['Fresh Plant, Madurai', 'Fresh DC, Trichy']));
    expect(new Set(list).size).toBe(list.length);
  });

  test('More options opens its list once; choosing from it moves on and never returns to the same question', async ({ page, request }) => {
    // Make the usual route differ from the latest shipment, so it sits under More options. The usual route is the most
    // frequent one, and earlier tests may have booked either route many times: book the latest on the route that is not the usual one.
    const anita = await asUser(request, USERS.shipperHead);
    const usualNow = async () => ((await (await anita.get('/assistant/guide/booking-form')).json()) as { suggestions: { routes: { values: { pickup: string } }[] } }).suggestions.routes[0]?.values.pickup ?? '';
    // Book the latest on Pune → Hyderabad; if that makes it the usual route (a fresh or tied database), lead it by two
    // and book the latest on the other route instead.
    await pastShipment(request);
    if ((await usualNow()).startsWith('Chakan Warehouse')) {
      await pastShipment(request);
      await pastShipment(request);
      const r = await refs(anita);
      const t = await book(anita, r, { sourcingMode: 'CONTRACT', carrierIds: [r.kaveri], materials: [{ name: 'Chennai latest', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 9 });
      expect((await carrierAccepts(request, t.number, r.kaveri)).status()).toBe(200);
    }

    await openChat(page);
    await clickBook(page);
    const asked = replies(page);
    await expect(lastReply(page)).toContainText(HISTORY_TEXT);
    // At most two choices are shown; the rest are under More options.
    const shown = await chips(page).allInnerTexts();
    expect(shown.length).toBeLessThanOrEqual(2);
    await lastReply(page).getByTestId('assistant-more').click();
    const options = lastReply(page).getByTestId('assistant-list-option');
    const labels = await options.allInnerTexts();
    expect(labels.length).toBeGreaterThan(0);
    // Nothing is listed twice, and nothing under More options repeats a choice already shown.
    expect(new Set(labels).size).toBe(labels.length);
    for (const l of labels) for (const s of shown) expect(s).not.toContain(l.split('\n')[0]!);
    // One tap on a usual route goes on to the mode choice, a single new message, not back to the same question.
    const before = await asked.count();
    await options.first().click();
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    expect(await asked.count()).toBe(before + 1);
    await expect(page.getByText(HISTORY_TEXT)).toHaveCount(1);
  });

  test('no suggestion is offered twice in the history message', async ({ page, request }) => {
    await pastShipment(request);
    await openChat(page);
    await clickBook(page);
    await expect(lastReply(page)).toContainText(HISTORY_TEXT);
    const all = [
      ...(await chips(page).allInnerTexts()),
      ...(await lastReply(page).getByTestId('assistant-more').count() ? (await (async () => {
        await lastReply(page).getByTestId('assistant-more').click();
        return lastReply(page).getByTestId('assistant-list-option').allInnerTexts();
      })()) : []),
    ].map((t) => t.replace(/\s+/g, ' ').trim());
    expect(new Set(all).size).toBe(all.length);
  });
});

test.describe('Typed text: one sentence fills what it can; the rest is asked', () => {
  test('natural language: details, places and date are read from one sentence, and they fill the one form', async ({ page, request }) => {
    const user = await pastShipment(request).then(() => USERS.shipperHead);
    await openChat(page, user);
    await type(page, 'I want to send 5 tonnes of rice from Pune to Hyderabad tomorrow');
    await expect(lastReply(page)).toContainText(/Got it: 5 tonnes, Rice[^,]*, Pune to Hyderabad/);
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    // The mode is the one thing still missing: nothing is booked and no card yet.
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    await chooseMode(page, 'Broadcast');
    // The whole form comes with the sentence in it, and asks only for the rest.
    const h = tripForm(page);
    await expect(lastReply(page)).toContainText('I still need the');
    await expect(h.getByTestId('assistant-route-pickup')).toHaveValue('Chakan Warehouse, Pune');
    await expect(h.getByTestId('assistant-route-drop')).toHaveValue('Medchal DC, Hyderabad');
    await expect(h.getByTestId('assistant-date')).toHaveValue(dayIn(1));
    await expect(h.getByTestId('assistant-field-material')).toHaveValue(/^Rice/);
    await expect(h.getByTestId('assistant-field-weight')).toHaveValue('5');
    await expect(h.getByTestId('assistant-field-weightUnit')).toHaveValue('tonnes');
    await expect(h.getByTestId('assistant-group-ok')).toBeDisabled();
    await h.locator('[data-testid="assistant-slot"][data-value="09:00"]').click();
    await h.getByTestId('assistant-field-packageQty').fill('10');
    await h.getByTestId('assistant-field-packageUnit').selectOption('Cartons');
    await expect(h.getByTestId('assistant-group-ok')).toBeEnabled();
    await h.getByTestId('assistant-group-ok').click();
    await expect(cardLine(page, 'Pickup')).toContainText('Chakan Warehouse, Pune');
    await expect(cardLine(page, 'Drop')).toContainText('Medchal DC, Hyderabad');
    await expect(cardLine(page, 'Weight')).toContainText('5 t');
    await expect(cardLine(page, 'Material')).toContainText('Rice');
  });

  test('a correction changes the one field named and keeps everything else', async ({ page, request }) => {
    await pastShipment(request);
    await openChat(page);
    await type(page, 'send 6 tonnes of rice from Pune to Hyderabad tomorrow');
    await expect(lastReply(page)).toContainText(/Got it: 6 tonnes, Rice[^,]*, Pune to Hyderabad/);
    await type(page, 'change my pickup to Chennai');
    await expect(lastReply(page)).toContainText("I've changed the pickup to Ambattur DC, Chennai");
    await type(page, 'change my drop to Bengaluru');
    await expect(lastReply(page)).toContainText("I've changed the drop to Hosur Plant, Bengaluru");
    await chooseMode(page, 'Broadcast');
    const h = tripForm(page);
    // The weight and goods from the first sentence are still there; only the route changed.
    await expect(h.getByTestId('assistant-route-pickup')).toHaveValue('Ambattur DC, Chennai');
    await expect(h.getByTestId('assistant-field-weight')).toHaveValue('6');
    await expect(h.getByTestId('assistant-field-material')).toHaveValue(/^Rice/);
    await h.locator('[data-testid="assistant-slot"][data-value="09:00"]').click();
    await h.getByTestId('assistant-field-packageQty').fill('10');
    await h.getByTestId('assistant-field-packageUnit').selectOption('Cartons');
    await h.getByTestId('assistant-group-ok').click();
    await expect(cardLine(page, 'Pickup')).toContainText('Ambattur DC, Chennai');
    await expect(cardLine(page, 'Drop')).toContainText('Hosur Plant, Bengaluru');
    await expect(cardLine(page, 'Weight')).toContainText('6 t');
  });

  test('typed "change my pickup to Chennai" while the form is open fills the pickup and keeps the other fields', async ({ page }) => {
    await openChat(page);
    await type(page, 'send 6 tonnes of rice from Pune to Hyderabad tomorrow');
    await chooseMode(page, 'Broadcast');
    await expect(tripForm(page).getByTestId('assistant-route-pickup')).toHaveValue('Chakan Warehouse, Pune');
    await type(page, 'change my pickup to Chennai');
    // The form is shown again (the old one is a record) with the new pickup and everything else as it was.
    const h = tripForm(page);
    await expect(h.getByTestId('assistant-route-pickup')).toHaveValue('Ambattur DC, Chennai');
    await expect(h.getByTestId('assistant-route-drop')).toHaveValue('Medchal DC, Hyderabad');
    await expect(h.getByTestId('assistant-date')).toHaveValue(dayIn(1));
    await expect(h.getByTestId('assistant-field-weight')).toHaveValue('6');
    await expect(h.getByTestId('assistant-field-material')).toHaveValue(/^Rice/);
    await expect(page.locator('[data-testid="assistant-group"][aria-disabled="true"]')).toHaveCount(1);
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  });

  test('a follow-up keeps the context: places, weight and a changed weight build on the earlier messages', async ({ page }) => {
    await openChat(page);
    await type(page, 'book 5 tonnes of rice from Pune');
    await expect(lastReply(page)).toContainText(/Got it: 5 tonnes, Rice[^,]*, pickup Chakan Warehouse, Pune/);
    await type(page, 'to Hyderabad');
    await expect(lastReply(page)).toContainText('drop Medchal DC, Hyderabad');
    await type(page, 'make it 8 tonnes');
    await expect(lastReply(page)).toContainText("I've updated 8 tonnes");
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    // All of it arrives in the blocks that follow, and the route is not asked again.
    await chooseMode(page, 'Broadcast');
    const h = tripForm(page);
    await expect(h.getByTestId('assistant-route-pickup')).toHaveValue('Chakan Warehouse, Pune');
    await expect(h.getByTestId('assistant-route-drop')).toHaveValue('Medchal DC, Hyderabad');
    await expect(h.getByTestId('assistant-field-weight')).toHaveValue('8');
    await expect(h.getByTestId('assistant-field-material')).toHaveValue(/^Rice/);
  });

  test('missing mandatory details are asked for, by name, and Continue waits for them', async ({ page }) => {
    await openChat(page);
    await type(page, 'send 4 tonnes of cement');
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    await chooseMode(page, 'Broadcast');
    // No place, date or packages were given: the form names them and will not go on until each is filled.
    const g = tripForm(page);
    await expect(lastReply(page)).toContainText('I still need the pickup and drop, date and time slot, packages');
    await expect(g.getByTestId('assistant-field-weight')).toHaveValue('4');
    await expect(g.getByTestId('assistant-group-ok')).toBeDisabled();
    await g.getByTestId('assistant-route-pickup').fill(LANE_B.pickup);
    await g.getByTestId('assistant-route-drop').fill(LANE_B.drop);
    await expect(g.getByTestId('assistant-group-ok')).toBeDisabled();
    await g.getByTestId('assistant-date').fill('');
    await g.getByTestId('assistant-date').fill(dayIn(1));
    await expect(g.getByTestId('assistant-group-ok')).toBeDisabled();
    await g.getByTestId('assistant-slot').first().click();
    await expect(g.getByTestId('assistant-group-ok')).toBeDisabled();
    await g.getByTestId('assistant-field-packageQty').fill('10');
    await g.getByTestId('assistant-field-packageUnit').selectOption('Bags');
    await expect(g.getByTestId('assistant-group-ok')).toBeEnabled();
  });

  test('"What is Contract Booking?" and "skip this question" are answered without losing the booking', async ({ page }) => {
    await openChat(page);
    await type(page, 'I want to book a shipment');
    await skipHistory(page);
    await type(page, 'What is Contract Booking?');
    await expect(lastReply(page)).toContainText('Contract Booking offers your load at the rates you have already agreed');
    await expect(modeChoice(page)).toBeVisible();
    await type(page, 'skip this question');
    await expect(lastReply(page)).toContainText('I do need this one');
    await expect(modeChoice(page)).toBeVisible();
    await chooseMode(page, 'Broadcast');
    await expect(tripForm(page)).toBeVisible();
  });
});

test.describe('Voice: permission, recording, transcript in the box, same flow, errors handled', () => {
  test('microphone permission denied: a clear message, typing still works, Try again asks again', async ({ page, request }) => {
    const user = await freshShipper(request);
    await fakeSpeech(page);
    await openChat(page, user);
    await failSpeech(page, 'not-allowed');
    await page.getByTestId('assistant-mic').click();
    await expect(page.getByTestId('assistant-voice-error')).toContainText('Microphone access is blocked');
    await expect(page.getByTestId('assistant-voice-bar')).toHaveCount(0);
    // Typing is not blocked.
    await type(page, 'book a shipment');
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    // Allowed now: Try again records.
    await failSpeech(page, '');
    await page.getByTestId('assistant-voice-retry').click();
    await expect(page.getByTestId('assistant-voice-bar')).toContainText('Listening');
    await page.getByTestId('assistant-mic-cancel').click();
    await expect(page.getByTestId('assistant-voice-bar')).toHaveCount(0);
    await expect(input(page)).toHaveValue('');
  });

  test('record, stop: the transcript fills the box, can be edited, and Send runs the same AI flow', async ({ page }) => {
    await fakeSpeech(page);
    await openChat(page);
    await page.getByTestId('assistant-mic').click();
    await expect(page.getByTestId('assistant-voice-bar')).toBeVisible();
    await say(page, 'send five tonnes of rice from Pune to Hyderabad tomorrow');
    await page.getByTestId('assistant-mic-stop').click();
    const text = 'send five tonnes of rice from Pune to Hyderabad tomorrow';
    await expect(input(page)).toHaveValue(text);
    // Nothing is sent by itself, and the user can still change it.
    await expect(userMessages(page)).toHaveCount(0);
    await input(page).fill(`${text} at 9 am`);
    await page.getByTestId('assistant-send').click();
    // Number words became digits, places and goods were read, the same mode choice follows.
    await expect(lastReply(page)).toContainText(/Got it: 5 tonnes, Rice[^,]*, Pune to Hyderabad/);
    await expect(lastReply(page)).toContainText(MODE_TEXT);
    await expect(userMessages(page)).toHaveCount(1);
  });

  test('more speech after a first recording is added to what is in the box', async ({ page }) => {
    await fakeSpeech(page);
    await openChat(page);
    await input(page).fill('book a shipment');
    await page.getByTestId('assistant-mic').click();
    await say(page, 'from Pune');
    await page.getByTestId('assistant-mic-stop').click();
    await expect(input(page)).toHaveValue('book a shipment from Pune');
  });

  test('a speech service error is shown in words, the box is untouched, and nothing is sent', async ({ page }) => {
    await fakeSpeech(page);
    await openChat(page);
    await failSpeech(page, 'network');
    await page.getByTestId('assistant-mic').click();
    await expect(page.getByTestId('assistant-voice-error')).toContainText('needs an internet connection');
    await expect(input(page)).toHaveValue('');
    await expect(userMessages(page)).toHaveCount(0);
    // And hearing nothing says so, too.
    await failSpeech(page, 'no-speech');
    await page.getByTestId('assistant-voice-retry').click();
    await expect(page.getByTestId('assistant-voice-error')).toContainText("didn't hear anything");
  });
});

test.describe('Booking: grouped blocks, auto-filled values, availability checks, one confirmation', () => {
  test('exactly one Continue between the mode choice and the review card', async ({ page }) => {
    await openChat(page);
    await beginBooking(page);
    await chooseMode(page, 'Broadcast');
    const form = tripForm(page);
    // One form with one Continue holds every answer; nothing else is asked before the card.
    await expect(allTripForms(page)).toHaveCount(1);
    await expect(form.getByTestId('assistant-group-ok')).toHaveCount(1);
    await expect(page.getByTestId('assistant-group-ok')).toHaveCount(1);
    await expect(form.getByTestId('assistant-field-truckType')).toHaveCount(0);
    const asked = await replies(page).count();
    await fillTrip(page, {});
    await expect(card(page)).toBeVisible();
    // The one form was the only block; it is now a record and cannot be sent again, and the card followed it directly.
    await expect(allTripForms(page)).toHaveCount(1);
    await expect(page.locator('[data-testid="assistant-group"][aria-disabled="true"]')).toHaveCount(1);
    await expect(page.getByTestId('assistant-group-ok')).toBeDisabled();
    expect(await replies(page).count()).toBeLessThanOrEqual(asked + 1);
    await expect(lastReply(page)).toContainText("I've assigned");
  });

  test('the truck is assigned for the user, marked Suggested, and says so before Confirm', async ({ page }) => {
    await openChat(page);
    await beginBooking(page);
    await bookToCard(page, { mode: 'Broadcast', truck: false });
    await expect(lastReply(page)).toContainText(/I've assigned 32ft SXL/);
    await expect(lastReply(page)).toContainText('You can change the truck before you confirm');
    await expect(cardLine(page, 'Truck')).toContainText('32ft SXL');
    await expect(cardLine(page, 'Truck').getByTestId('summary-suggested')).toBeVisible();
    await expect(cardLine(page, 'Truck').getByTestId('summary-edit')).toBeVisible();
  });

  test('values filled from the sentence stay editable: the changed weight is what the card shows', async ({ page }) => {
    await openChat(page);
    await type(page, 'send 5 tonnes of rice from Pune to Hyderabad tomorrow');
    await chooseMode(page, 'Broadcast');
    const h = tripForm(page);
    await expect(h.getByTestId('assistant-field-weight')).toHaveValue('5');
    await expect(h.getByTestId('assistant-field-weight')).toBeEditable();
    await fillTrip(page, { material: 'Rice', weight: '6.5' });
    await expect(cardLine(page, 'Weight')).toContainText('6.5 t');
  });

  test('Contract: availability and contracts are checked again for the route, truck and date; the carrier is on the card', async ({ page }) => {
    const seen: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('route-availability')) seen.push(r.url());
    });
    await openChat(page);
    await beginBooking(page);
    await bookToCard(page, { mode: 'Contract', date: dayIn(2) });
    // The server was asked for the contract trucks of this route on this date (not remembered from earlier).
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.some((u) => u.includes('mode=CONTRACT') && u.includes(`pickupDate=${dayIn(2)}`))).toBe(true);
    await expect(card(page)).toContainText('Contract');
    await expect(card(page)).toContainText('Kaveri Roadlines');
    await expect(cardLine(page, 'Pickup date')).toBeVisible();
    // A new date is checked again: changing the date on the card runs the availability call once more.
    const n = seen.length;
    await card(page).locator('[data-testid="summary-edit"][data-key="pickupDate"]').click();
    const editor = card(page).getByTestId('summary-editor');
    await editor.locator('input[type="date"]').fill(dayIn(3));
    await editor.getByTestId('summary-save').click();
    await expect.poll(() => seen.length).toBeGreaterThan(n);
  });

  test('nothing is booked until Confirm; Confirm books exactly one shipment', async ({ page, request }) => {
    const before = await tripCount(request);
    await openChat(page);
    await beginBooking(page);
    await bookToCard(page, { mode: 'Broadcast' });
    await expect(card(page).getByTestId('assistant-action-confirm')).toBeEnabled();
    // The review card is a proposal: no shipment exists yet, even after a pause.
    await page.waitForTimeout(1000);
    expect(await tripCount(request)).toBe(before);
    const number = await confirmCard(page);
    expect(await tripCount(request)).toBe(before + 1);
    const anita = await asUser(request, USERS.shipperHead);
    const found = (await (await anita.get(`/trips?days=0&q=${number}`)).json()) as { trips: { number: string }[] };
    expect(found.trips.map((t) => t.number)).toContain(number);
  });

  test('Cancel on the card books nothing', async ({ page, request }) => {
    const before = await tripCount(request);
    await openChat(page);
    await beginBooking(page);
    await bookToCard(page, { mode: 'Broadcast' });
    await card(page).getByTestId('assistant-action-cancel').click();
    await expect(card(page)).not.toHaveAttribute('data-status', 'CONFIRMED');
    expect(await tripCount(request)).toBe(before);
  });

  test('a double click on Confirm creates exactly one shipment', async ({ page, request }) => {
    const before = await tripCount(request);
    await openChat(page);
    await beginBooking(page);
    await bookToCard(page, { mode: 'Broadcast' });
    await card(page).getByTestId('assistant-action-confirm').dblclick();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    await page.waitForTimeout(1000);
    expect(await tripCount(request)).toBe(before + 1);
  });
});

/** The real route-availability answer, with each truck's fleet made to depend on the weight asked: a truck smaller than the load has none that fits. */
const CAPACITY_T: Record<string, number> = { '19ft': 7, '32ft SXL': 9, '32ft MXL': 18 };
async function capacityAware(page: import('@playwright/test').Page) {
  await page.route(/\/api\/assistant\/guide\/route-availability/, async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { carriers?: { trucks: { truckType: string; fleet: string; freeCount: number | null }[] }[]; otherContracts?: { trucks: { truckType: string; fleet: string; freeCount: number | null }[] }[] };
    const w = Number(new URL(route.request().url()).searchParams.get('weight') ?? 0);
    for (const c of [...(body.carriers ?? []), ...(body.otherContracts ?? [])])
      for (const t of c.trucks) {
        const fits = !w || w <= (CAPACITY_T[t.truckType] ?? 99);
        t.fleet = fits ? 'FREE' : 'NO_TRUCK';
        t.freeCount = fits ? 2 : 0;
      }
    await route.fulfill({ response: res, json: body });
  });
}

test.describe('The assigned truck: the first offered that fits the weight, and the user can change it', () => {
  test('a light load gets the first truck offered; a heavy one never gets a truck that is too small', async ({ page, request }) => {
    await capacityAware(page);
    const w = await world(request); // Broadcast offers 19ft, 32ft MXL and 32ft SXL here
    const truckFor = async (weight: string) => {
      await page.getByTestId('assistant-new-chat').click();
      await clickBook(page);
      await skipHistory(page);
      await chooseMode(page, 'Broadcast');
      await fillTrip(page, { pickup: w.from, drop: w.to, weight });
      await expect(card(page)).toBeVisible();
      return (await cardLine(page, 'Truck').innerText()).replace(/\s+/g, ' ');
    };
    await openChat(page);
    expect(await truckFor('5')).toContain('19ft'); // the first offered, and it carries 5 t
    expect(await truckFor('8')).toContain('32ft MXL'); // 19ft carries 7 t at most: skipped, the next that fits
    expect(await truckFor('16')).toContain('32ft MXL'); // SXL carries 9 t: not given
    expect(await truckFor('16')).not.toContain('32ft SXL');
  });

  test('a weight raised later on the summary card moves the truck to one that fits', async ({ page, request }) => {
    await capacityAware(page);
    const w = await world(request);
    await openChat(page);
    await beginBooking(page);
    await chooseMode(page, 'Broadcast');
    await fillTrip(page, { pickup: w.from, drop: w.to, weight: '5' });
    await expect(cardLine(page, 'Truck')).toContainText('19ft');
    await card(page).locator('[data-testid="summary-edit"][data-key="weight"]').click();
    const editor = card(page).getByTestId('summary-editor');
    await editor.getByLabel('Weight', { exact: true }).fill('16');
    await editor.getByTestId('summary-save').click();
    await expect(cardLine(page, 'Weight')).toContainText('16 t');
    await expect(cardLine(page, 'Truck')).toContainText('32ft MXL');
    await expect(cardLine(page, 'Truck')).not.toContainText('19ft');
    await expect(lastReply(page)).toContainText('no longer fits');
  });

  test('a truck changed on the card sticks: other edits keep it, and the booked shipment has it', async ({ page, request }) => {
    const w = await world(request);
    await openChat(page);
    await beginBooking(page);
    await chooseMode(page, 'Broadcast');
    await fillTrip(page, { pickup: w.from, drop: w.to, weight: '5' });
    await expect(card(page)).toBeVisible();
    const assigned = (await cardLine(page, 'Truck').innerText()).replace(/\s+/g, ' ');
    const other = ['19ft', '32ft MXL', '32ft SXL'].find((t) => !assigned.includes(t))!;
    await changeTruck(page, other);
    await expect(cardLine(page, 'Truck').getByTestId('summary-suggested')).toHaveCount(0);
    // Another edit on the card (the date) leaves the chosen truck alone.
    await card(page).locator('[data-testid="summary-edit"][data-key="pickupDate"]').click();
    const editor = card(page).getByTestId('summary-editor');
    await editor.locator('input[type="date"]').fill(dayIn(2));
    await editor.getByTestId('summary-save').click();
    await expect(cardLine(page, 'Pickup date')).toBeVisible();
    await expect(cardLine(page, 'Truck')).toContainText(other);
    const number = await confirmCard(page);
    const anita = await asUser(request, USERS.shipperHead);
    const found = (await (await anita.get(`/trips?days=0&q=${number}`)).json()) as { trips: { id: string }[] };
    const { trip } = (await (await anita.get(`/trips/${found.trips[0]!.id}`)).json()) as { trip: { truckType: string } };
    expect(trip.truckType).toBe(other);
  });

  test('a valid package type is kept when only the quantity is wrong', async ({ page }) => {
    await openChat(page);
    await beginBooking(page);
    await chooseMode(page, 'Broadcast');
    await fillTrip(page, { qty: '0', unit: 'Bags' });
    await expect(card(page)).toHaveCount(0);
    await expect(tripForm(page).getByTestId('assistant-field-packageUnit')).toHaveValue('Bags');
  });

  test('invalid values are refused together, in one message, and the form comes back with the valid ones kept', async ({ page }) => {
    await openChat(page);
    await beginBooking(page);
    await chooseMode(page, 'Broadcast');
    await fillTrip(page, { weight: '61', qty: '0', material: 'Spices' });
    await expect(card(page)).toHaveCount(0);
    await expect(lastReply(page)).toContainText(/60/);
    await expect(lastReply(page)).toContainText(/package/i);
    const g = tripForm(page);
    await expect(g.getByTestId('assistant-route-pickup')).toHaveValue(LANE_B.pickup);
    await expect(g.getByTestId('assistant-route-drop')).toHaveValue(LANE_B.drop);
    await expect(g.getByTestId('assistant-date')).toHaveValue(dayIn(1));
    await expect(g.locator('[data-testid="assistant-slot"][data-value="09:00"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(g.getByTestId('assistant-field-material')).toHaveValue('Spices');
    await g.getByTestId('assistant-field-weight').fill('8');
    await g.getByTestId('assistant-field-packageQty').fill('10');
    await g.getByTestId('assistant-field-packageUnit').selectOption('Cartons');
    await g.getByTestId('assistant-group-ok').click();
    await expect(card(page)).toBeVisible();
  });
});

test.describe('Regression: carrier assistant, tracking and roles', () => {
  test('the carrier assistant works as before: its menu, its typed help, and no booking', async ({ page }) => {
    await openChat(page, USERS.carrier);
    await expect(chips(page).first()).toBeVisible();
    await expect(panel(page)).not.toContainText('Book a shipment');
    await type(page, 'hello');
    await expect(lastReply(page)).toContainText('Hello Vijay! What can I help you with today?');
    await type(page, 'I want to book a shipment');
    await expect(lastReply(page)).not.toContainText(MODE_TEXT);
    await expect(page.getByTestId('assistant-mode-choice')).toHaveCount(0);
    await expect(page.getByTestId('assistant-group')).toHaveCount(0);
  });

  test('tracking still works: a shipment number is looked up and linked', async ({ page, request }) => {
    const past = await pastShipment(request);
    await openChat(page);
    await type(page, `track ${past.number}`);
    await expect(lastReply(page)).toContainText(past.number);
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: 'Open shipment details' })).toHaveAttribute('href', /\/shipments\//);
  });

  test('a carrier cannot book: the booking APIs refuse the role', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.get('/assistant/guide/booking-form')).status()).toBe(403);
    expect((await vijay.get('/bookings/route-availability?mode=CONTRACT&pickupAddressId=x&dropAddressId=y')).status()).toBe(403);
    const res = await vijay.post('/bookings', { pickupAddressId: 'x', dropAddressId: 'y' });
    expect(res.status()).toBe(403);
  });
});

test.describe('Screenshots for the record (1440 wide)', () => {
  test('the flow, step by step, desktop', async ({ page, request }) => {
    await pastShipment(request);
    await captureFlow(page, 'desktop-1440');
  });
});
