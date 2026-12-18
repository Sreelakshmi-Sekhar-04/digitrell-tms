import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { book, bookPune, refs, tomorrow } from './trips.helpers';
import {
  LANE_A, bookToCard, card, chooseMode, confirmCard, dayIn, lastReply, replies, tripForm,
  openChat, clickBook, skipHistory, pastShipment, panel,
} from './assistant.simple.helpers';

/**
 * Fixes to the chat assistant: repeat suggestions without duplicates (F1), prefill that the server would refuse (F2), "Already
 * have" and defaults (F3), scrolling to a tall reply's start (F4), the card's next options and a replaced card (F5), races (F6),
 * dates that are not in the past (F7) and reopened chats (F8). Bookings are made as Anita (the seed company), so the
 * demo company's counts that other tests check do not change.
 */
const IST = () => new Date(Date.now() + 5.5 * 3600_000);
const open = (page: Page) => page.locator('[data-testid="assistant-group"]:not([aria-disabled="true"])').last();
const chipsOf = (page: Page) => lastReply(page).getByTestId('assistant-chip');

test.describe('F1: repeat suggestions', () => {
  test('the same shipment typed with other capitals or spaces is offered once, with the place capitalised', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    for (const name of ['steel', 'Steel', '  STEEL ']) {
      await book(anita, r, { materials: [{ name, packageQty: 5, packageUnit: 'Cartons' }], weightTonnes: 5 });
    }
    const { recent } = (await (await anita.get('/assistant/guide/booking-form')).json()) as { recent: { label: string; values: { pickup: string; material: string } }[] };
    const key = (l: string) => l.replace(/\s+/g, ' ').trim().toLowerCase();
    const keys = recent.map((x) => key(x.label));
    expect(new Set(keys).size).toBe(keys.length);
    expect(recent.filter((x) => /steel/i.test(x.label))).toHaveLength(1);
    // Place names are capitalised in the label only; the values are what the booking uses.
    for (const x of recent) for (const place of x.label.split(' · ')[0].split(' → ')) expect(place[0]).toBe(place[0].toUpperCase());
    expect(recent.every((x) => !!x.values.pickup)).toBe(true);
    await openChat(page);
    await clickBook(page);
    // One message with at most two choices; the list of shipments to repeat shows each shipment once.
    await expect(lastReply(page)).toContainText('Based on your previous shipments');
    expect(await chipsOf(page).count()).toBeLessThanOrEqual(2);
    await page.getByTestId('assistant-input').fill('repeat a previous shipment');
    await page.getByTestId('assistant-input').press('Enter');
    await expect(lastReply(page)).toContainText('Which shipment should I repeat?');
    const labels = (await lastReply(page).locator('[data-testid="assistant-chip"], [data-testid="assistant-list-option"]').allInnerTexts()).filter((t) => /steel/i.test(t));
    expect(labels.length).toBeLessThanOrEqual(1);
  });
});

test.describe('F2 and F3: prefill and defaults', () => {
  test('a retired truck type is left blank and asked; matches ignore case; a weight-unit default is selected, not listed', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.route('**/api/assistant/guide/booking-form', async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      json.recent = [
        {
          label: 'Old → Route · 20ft SXL · wheat atta',
          values: { pickup: 'sriperumbudur plant, chennai', drop: 'WHITEFIELD DC, BENGALURU', truckType: '20ft SXL', material: 'wheat atta' },
        },
      ];
      await route.fulfill({ response: res, json });
    });
    await page.getByTestId('assistant-open').click();
    await clickBook(page);
    await chipsOf(page).first().click();
    await expect(lastReply(page)).toContainText('Truck type could not be kept');
    await chooseMode(page, 'Broadcast');
    // The one form comes with what the copy gave: the route matched ignoring case, the goods and the default weight unit.
    const form = tripForm(page);
    await expect(form).toBeVisible();
    await expect(form.getByTestId('assistant-route-pickup')).toHaveValue(/sriperumbudur plant, chennai/i);
    // The retired truck is not carried over: the form has no truck field and the card gets a truck that is on offer.
    await expect(form.getByTestId('assistant-field-truckType')).toHaveCount(0);
    // F3: the server's default (tonnes) is selected in its own field, and the copied goods are matched ignoring case.
    await expect(form.getByTestId('assistant-field-weightUnit')).toHaveValue('tonnes');
    await expect(form.getByTestId('assistant-field-material')).toHaveValue('Wheat atta');
    await form.getByTestId('assistant-date').fill(dayIn(1));
    await form.locator('[data-testid="assistant-slot"][data-value="09:00"]').click();
    await form.getByTestId('assistant-field-packageQty').fill('10');
    await form.getByTestId('assistant-field-packageUnit').selectOption('Cartons');
    await form.getByTestId('assistant-field-weight').fill('6');
    await form.getByTestId('assistant-group-ok').click();
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toContainText('Sriperumbudur Plant, Chennai');
  });
});

test.describe('F4: a tall reply is shown from its start', () => {
  test.use({ viewport: { width: 1280, height: 480 } });
  test('the trip form is taller than the view: its first line stays in view', async ({ page }) => {
    await openChat(page);
    await clickBook(page);
    await skipHistory(page);
    await chooseMode(page, 'Broadcast');
    await expect(tripForm(page)).toBeVisible();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    const body = (await page.getByTestId('assistant-body').boundingBox())!;
    const reply = (await lastReply(page).boundingBox())!;
    expect(reply.height).toBeGreaterThan(body.height - 24);
    expect(reply.y).toBeGreaterThanOrEqual(body.y - 2);
    expect(reply.y).toBeLessThan(body.y + 40);
  });
});

test.describe('F7: no past dates or times', () => {
  test('the date starts today (India), reaches 60 days, and a slot that has passed is not offered', async ({ page }) => {
    await openChat(page);
    await clickBook(page);
    await skipHistory(page);
    await chooseMode(page, 'Broadcast');
    const today = IST().toISOString().slice(0, 10);
    const sched = tripForm(page);
    const date = sched.getByTestId('assistant-date');
    await expect(date).toHaveAttribute('min', today);
    await expect(date).toHaveAttribute('max', new Date(IST().getTime() + 60 * 86400_000).toISOString().slice(0, 10));
    // A past day typed in offers no slot, so Continue stays disabled and nothing is proposed.
    const yesterday = new Date(IST().getTime() - 86400_000).toISOString().slice(0, 10);
    await date.fill(yesterday);
    await expect(sched.getByTestId('assistant-slot')).toHaveCount(0);
    await expect(sched.getByTestId('assistant-group-ok')).toBeDisabled();
    await expect(card(page)).toHaveCount(0);
    // Today: each slot is offered only while it is still ahead in India.
    await date.fill(today);
    const now = IST().toISOString().slice(0, 16);
    for (const t of ['09:00', '12:00', '15:00']) {
      const slot = sched.locator(`[data-testid="assistant-slot"][data-value="${t}"]`);
      if (`${today}T${t}` < now) await expect(slot).toHaveCount(0);
      else await expect(slot).toBeEnabled();
    }
    // Tomorrow: all of them.
    await date.fill(dayIn(1));
    for (const t of ['09:00', '12:00', '15:00']) await expect(sched.locator(`[data-testid="assistant-slot"][data-value="${t}"]`)).toBeEnabled();
  });
});

test.describe('F5 and F8: the card, what comes next, and reopened chats', () => {
  test('cancel stops the card; a confirmed card keeps its link; a reopened chat still shows it', async ({ page, request }) => {
    await openChat(page);
    await clickBook(page);
    await skipHistory(page);
    await bookToCard(page, { lane: LANE_A, mode: 'Broadcast', cargo: { material: 'Wheat atta', qty: '10', unit: 'Cartons', weight: '14' } });
    const first = card(page);
    await expect(first).toHaveAttribute('data-status', 'PENDING');
    await expect(first.getByTestId('assistant-action-edit')).toBeVisible();
    // Cancelled: nothing is booked and the card has no Confirm any more.
    await first.getByTestId('assistant-action-cancel').click();
    await expect(first).toHaveAttribute('data-status', 'CANCELLED');
    await expect(first.getByTestId('assistant-action-confirm')).toHaveCount(0);

    // A new booking: confirmed, with a link to the shipment.
    await page.getByTestId('assistant-new-chat').click();
    await clickBook(page);
    await skipHistory(page);
    await bookToCard(page, { lane: LANE_A, mode: 'Broadcast', cargo: { material: 'Wheat atta', qty: '10', unit: 'Cartons', weight: '14' } });
    await confirmCard(page);
    await expect(card(page).getByTestId('assistant-action-edit')).toHaveCount(0);

    // F8: leave the chat, come back through Past chats: the card and its link are all there.
    await page.getByTestId('assistant-new-chat').click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    const reopened = page.getByTestId('assistant-action-card').last();
    await expect(reopened).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(reopened.getByTestId('assistant-action-result-link').first()).toHaveAttribute('href', /\/shipments\/[a-z0-9]+$/);
    await expect(page.getByTestId('assistant-trip-link').last()).toHaveAttribute('href', /\/shipments\/[a-z0-9]+$/);
    const anita = await asUser(request, USERS.shipperHead);
    const list = (await (await anita.get('/trips?days=0')).json()) as { trips: { number: string }[] };
    expect(list.trips.length).toBeGreaterThan(0);
  });

  test('a reopened chat with a card waiting can still be confirmed', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const values = { pickup: '', drop: '' };
    const f = (await (await anita.get('/assistant/guide/booking-form')).json()) as { form: { fields: { key: string; options?: string[] }[] } };
    const opt = (k: string, m: string) => f.form.fields.find((x) => x.key === k)!.options!.find((o) => o.includes(m))!;
    values.pickup = opt('pickup', 'Ambattur DC');
    values.drop = opt('drop', 'Hosur Plant');
    const res = await anita.post('/assistant/guide/booking', {
      values: {
        ...values, pickupDate: tomorrow(), reportingAt: `${tomorrow()}T09:00`, truckType: '32ft MXL',
        material: f.form.fields.find((x) => x.key === 'material')!.options![0], packageQty: '10',
        packageUnit: f.form.fields.find((x) => x.key === 'packageUnit')!.options![0], weight: '14', weightUnit: 'tonnes', sourcingMode: 'Broadcast',
      },
    });
    expect(res.status(), await res.text()).toBe(200);
    await openChat(page);
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    const c = page.getByTestId('assistant-action-card').last();
    await expect(c).toHaveAttribute('data-status', 'PENDING');
    await c.getByTestId('assistant-action-confirm').click();
    await expect(c).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(lastReply(page).getByTestId('assistant-action-result-link').first()).toHaveAttribute('href', /\/shipments\//);
  });
});

test.describe('F6: races', () => {
  test('New chat while a step loads: the old reply never lands in the new chat and nothing stays busy', async ({ page }) => {
    await openChat(page, USERS.demoHead);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/api/assistant/guide/booking-form', async (route) => {
      await held;
      await route.continue();
    });
    await clickBook(page);
    await expect(lastReply(page)).toHaveAttribute('data-status', 'streaming');
    await page.getByTestId('assistant-new-chat').click();
    await expect(page.getByTestId('assistant-empty')).toBeVisible();
    // Not busy: the menu works at once, while the old request is still pending.
    await expect(page.getByTestId('assistant-chip').first()).toBeEnabled();
    release();
    await page.waitForTimeout(500);
    // The late reply did not join the new chat.
    await expect(replies(page)).toHaveCount(1);
    await expect(panel(page)).not.toContainText('How would you like to book your shipment?');
    await page.getByTestId('assistant-more').first().click();
    await page.getByTestId('assistant-list-option').filter({ hasText: 'View shipments' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page)).toContainText('Which shipments would you like to see?');
  });

  test('opening a past chat while a step loads, and two quick opens: the last one wins', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const f = (await (await anita.get('/assistant/guide/booking-form')).json()) as { form: { fields: { key: string; options?: string[] }[] } };
    const o = (k: string) => f.form.fields.find((x) => x.key === k)!.options!;
    const ids: string[] = [];
    for (const weight of ['11', '13']) {
      const res = await anita.post('/assistant/guide/booking', {
        values: {
          pickup: o('pickup').find((x) => x.includes('Ambattur DC'))!, drop: o('drop').find((x) => x.includes('Hosur Plant'))!, pickupDate: tomorrow(),
          reportingAt: `${tomorrow()}T09:00`, truckType: '32ft MXL', material: o('material')[0], packageQty: '10', packageUnit: o('packageUnit')[0],
          weight, weightUnit: 'tonnes', sourcingMode: 'Broadcast',
        },
      });
      expect(res.status(), await res.text()).toBe(200);
      ids.push(((await res.json()) as { conversationId: string }).conversationId);
    }
    await openChat(page);
    // A step is loading, then a past chat is opened.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/api/assistant/guide/booking-form', async (route) => {
      await held;
      await route.continue();
    });
    await clickBook(page);
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    await expect(page.getByTestId('assistant-action-card').last()).toBeVisible();
    release();
    // The late reply did not join the opened chat, and the chat is not busy.
    await page.waitForTimeout(500);
    await expect(page.getByTestId('assistant-message')).toHaveCount(2); // the booking's own answers and its card
    await expect(page.getByTestId('assistant-input')).toBeEnabled();

    // Two quick opens: the first is slow, the second is fast; the second must be what stays.
    await page.getByTestId('assistant-new-chat').click();
    await page.getByTestId('assistant-history-toggle').click();
    const rows = page.getByTestId('assistant-conversation');
    await expect(rows).toHaveCount(await rows.count());
    let releaseSlow: () => void = () => {};
    const slow = new Promise<void>((r) => (releaseSlow = r));
    await page.route(`**/api/assistant/conversations/${ids[0]}`, async (route) => {
      await slow;
      await route.continue();
    });
    const titleOf = async (i: number) => (await rows.nth(i).textContent()) ?? '';
    expect(await titleOf(0)).toContain('Book a shipment');
    // Newest first: ids[1] (13 t) is row 0, ids[0] (11 t) is row 1.
    await rows.nth(1).click(); // slow: ids[0]
    await rows.nth(0).click(); // fast: ids[1]
    await expect(page.getByTestId('assistant-action-card').last()).toBeVisible();
    releaseSlow();
    await page.waitForTimeout(500);
    await expect(page.getByTestId('assistant-message').first()).toContainText('Weight: 13');
    await expect(page.getByTestId('assistant-message').first()).not.toContainText('Weight: 11');
  });

  test('a double click on an option runs it once', async ({ page }) => {
    await openChat(page, USERS.demoHead);
    await page.getByTestId('assistant-chip').filter({ hasText: /^Track a shipment$/ }).dblclick();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(page.locator('[data-testid="assistant-message"][data-role="user"]')).toHaveCount(1);
    await expect(replies(page)).toHaveCount(2);
  });
});

test.describe('Carrier desk keeps the same chat rules', () => {
  test('a reopened carrier chat offers the carrier menu', async ({ page }) => {
    await openChat(page, USERS.carrier);
    await page.getByTestId('assistant-input').fill('What shipments are waiting for me?');
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await page.getByTestId('assistant-new-chat').click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    await expect(page.getByTestId('assistant-message').first()).toBeVisible();
    await page.getByTestId('assistant-new-chat').click();
    await expect(page.getByTestId('assistant-chip').filter({ hasText: /Quote requests|Available shipments/ }).first()).toBeVisible();
    await expect(panel(page)).not.toContainText('Book a shipment');
  });

  test('New chat while a carrier action is being prepared: its card never lands in the new chat', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/api/assistant/guide/action', async (route) => {
      await held;
      await route.continue();
    });
    await openChat(page, USERS.carrier);
    await page.getByTestId('assistant-input').fill(trip.number);
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await lastReply(page).locator('[data-testid="assistant-chip"], [data-testid="assistant-list-option"]').filter({ hasText: /^Accept/ }).first().click();
    await page.getByTestId('assistant-new-chat').click();
    const answered = page.waitForResponse('**/api/assistant/guide/action');
    release();
    await answered;
    await expect(page.getByTestId('assistant-chip').first()).toBeEnabled();
    await expect(page.getByTestId('assistant-message')).toHaveCount(1);
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  });
});
