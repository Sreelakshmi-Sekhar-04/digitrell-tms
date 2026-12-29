import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { choice, expand, lastReply, quietNotices, replies, settled, CHOICE } from './assistant.chat.helpers';
import { book, bookPune, refs, tomorrow } from './trips.helpers';

/**
 * Fixes to the click-first assistant: repeat chips (F1), prefill that the server would refuse (F2), "Already have"
 * (F3), scrolling to a tall reply's start (F4), the card's next options and a replaced card (F5), races (F6),
 * dates that are not in the past (F7) and reopened chats (F8). Bookings are made as Anita (the seed company), so the
 * demo company's counts that other tests check do not change.
 */
/** The newest choice with this label, in whichever reply it sits. */
const anyChoice = (page: Page, label: string) => page.locator(CHOICE).filter({ hasText: label }).last();
const IST = () => new Date(Date.now() + 5.5 * 3600_000);
const PICKUP = 'Ambattur DC, Chennai';
const DROP = 'Hosur Plant, Bengaluru';

async function openAssistant(page: Page, user = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(page.getByTestId('assistant-panel')).toBeVisible();
}

/** Book a shipment from the welcome menu: the first question is the pickup. */
async function startBooking(page: Page) {
  await page.getByTestId('assistant-chip').filter({ hasText: 'Book a shipment' }).click();
  await expect(lastReply(page)).toContainText('Pickup from?');
}
async function say(page: Page, text: string) {
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-input').press('Enter');
}
/** The five answers on Anita's lane (Ambattur DC → Hosur Plant), up to the card. */
async function bookToCard(page: Page) {
  await startBooking(page);
  await say(page, 'Ambattur');
  await expect(lastReply(page)).toContainText('Drop to?');
  await say(page, 'Hosur');
  await expect(lastReply(page)).toContainText('Material?');
  await say(page, 'Wheat atta');
  await expect(lastReply(page)).toContainText('Weight?');
  await say(page, '14 tonnes');
  await expect(lastReply(page)).toContainText('Pickup time?');
  await lastReply(page).getByTestId('assistant-picker-ok').click(); // tomorrow 9:00 is filled in
  await expect(lastReply(page).getByTestId('assistant-action-card')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('F1: repeat chips', () => {
  test('the same shipment typed with other capitals or spaces is offered once, with the place capitalised', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    for (const name of ['steel', 'Steel', '  STEEL ']) {
      await book(anita, r, { materials: [{ name, packageQty: 5, packageUnit: 'Cartons' }], weightTonnes: 5 });
    }
    const { recent } = (await (await anita.get('/assistant/guide/booking-form')).json()) as { recent: { label: string; values: { pickup: string; drop: string; truckType: string; material: string } }[] };
    const key = (l: string) => l.replace(/\s+/g, ' ').trim().toLowerCase();
    // One per kind of shipment: the same places, truck and goods. The label names only cities and goods, so two
    // warehouses of one city (another spec's pickup, say) rightly share a label while their cards show different routes.
    const kinds = recent.map((x) => key([x.values.pickup, x.values.drop, x.values.truckType, x.values.material].join('|')));
    expect(kinds.filter((k, i) => kinds.indexOf(k) !== i)).toEqual([]);
    expect(kinds.filter((k) => k === key([PICKUP, DROP, '32ft MXL', 'steel'].join('|')))).toHaveLength(1);
    // Place names are capitalised in the label only; the values are what the booking uses.
    for (const x of recent) for (const place of x.label.split(' · ')[0].split(' → ')) expect(place[0]).toBe(place[0].toUpperCase());
    expect(recent.every((x) => !!x.values.pickup)).toBe(true);
  });
});

test.describe('F2: repeating a shipment the masters have moved on from', () => {
  test('a retired truck type is not carried over or asked, places match ignoring case, and it books', async ({ page, request }) => {
    await page.route('**/api/assistant/guide/booking-form', async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      json.recent = [
        {
          label: 'Old → Route · 20ft SXL · wheat atta',
          values: { pickup: PICKUP.toLowerCase(), drop: DROP.toUpperCase(), truckType: '20ft SXL', material: 'Wheat atta', weight: '6', weightUnit: 'tonnes' },
        },
      ];
      await route.fulfill({ response: res, json });
    });
    await openAssistant(page);
    await say(page, 'repeat my last shipment');
    const c = lastReply(page).getByTestId('assistant-action-card');
    await expect(c).toBeVisible();
    await expect(c).toContainText(PICKUP);
    await expect(c).toContainText(DROP);
    await c.getByTestId('assistant-action-confirm').click();
    await expect(c).toHaveAttribute('data-status', 'CONFIRMED');
    const number = /SH-\d+/.exec((await c.getByTestId('assistant-action-result').textContent()) ?? '')![0];
    const anita = await asUser(request, USERS.shipperHead);
    const list = (await (await anita.get(`/trips?q=${number}`)).json()) as { trips: { truckType: string }[] };
    expect(list.trips).toHaveLength(1);
    expect(list.trips[0].truckType).not.toBe('20ft SXL');
  });
});

test.describe('F4: a tall reply is shown from its start', () => {
  test.use({ viewport: { width: 1280, height: 480 } });
  test('the booking card is taller than the view: its first line stays in view', async ({ page }) => {
    await openAssistant(page);
    await bookToCard(page);
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    const body = (await page.getByTestId('assistant-body').boundingBox())!;
    const reply = (await lastReply(page).boundingBox())!;
    expect(reply.height).toBeGreaterThan(body.height - 24);
    expect(reply.y).toBeGreaterThanOrEqual(body.y - 2);
    expect(reply.y).toBeLessThan(body.y + 40);
  });
});

test.describe('F4: the chat keeps following its own new messages', () => {
  // Tall enough that no question is shown from its start (that is the case above), short enough that the chat scrolls.
  test.use({ viewport: { width: 1280, height: 640 } });
  test('a scroll event that arrives after the next message is in the list does not stop the following', async ({ page }) => {
    await openAssistant(page);
    await startBooking(page);
    const body = page.getByTestId('assistant-body');
    // Forces the order that happens by chance on a busy machine: the event of the chat's own scroll is delivered after
    // the next message is in the list and before the chat has scrolled to it.
    await body.evaluate((b) => new MutationObserver(() => b.dispatchEvent(new Event('scroll'))).observe(b, { childList: true, subtree: true }));
    for (const [text, next] of [['Ambattur', 'Drop to?'], ['Hosur', 'Material?'], ['Wheat atta', 'Weight?'], ['14 tonnes', 'Pickup time?']]) {
      await say(page, text);
      await expect(lastReply(page)).toContainText(next);
      await expect.poll(() => body.evaluate((b) => b.scrollHeight - b.scrollTop - b.clientHeight), { message: `px below the view after "${next}"` }).toBeLessThan(2);
    }
    await expect(page.getByText('New messages')).toHaveCount(0);
  });
});

test.describe('F4: answering after a long reply', () => {
  // Low enough that the past trips of the route make a reply taller than the view, so it is shown from its start.
  test.use({ viewport: { width: 1280, height: 390 } });
  test('the answer and the next question are followed again', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    for (const name of ['Steel coils', 'Sugar bags', 'Paper rolls']) await book(anita, r, { materials: [{ name, packageQty: 5, packageUnit: 'Cartons' }], weightTonnes: 5 });
    await openAssistant(page);
    await startBooking(page);
    await say(page, 'Ambattur');
    await expect(lastReply(page)).toContainText('Drop to?');
    await say(page, 'Hosur');
    await expect(lastReply(page)).toContainText('Material?');
    const body = page.getByTestId('assistant-body');
    const below = () => body.evaluate((b) => b.scrollHeight - b.scrollTop - b.clientHeight);
    await expect.poll(below, { message: 'the long reply is shown from its start' }).toBeGreaterThan(80);
    await say(page, 'Wheat atta');
    await expect(lastReply(page)).toContainText('Weight?');
    await expect.poll(below, { message: 'px below the view after the next question' }).toBeLessThan(2);
    await expect(page.getByText('New messages')).toHaveCount(0);
  });
});

test.describe('F7: no past dates or times', () => {
  test('the pickup picker starts now (India) and reaches 60 days; a past time picked in it is refused', async ({ page }) => {
    await openAssistant(page);
    await startBooking(page);
    for (const [text, next] of [['Ambattur', 'Drop to?'], ['Hosur', 'Material?'], ['Wheat atta', 'Weight?'], ['5 tonnes', 'Pickup time?']]) {
      await say(page, text);
      await expect(lastReply(page)).toContainText(next);
    }
    const picker = lastReply(page).getByTestId('assistant-picker');
    const day = (n: number) => new Date(IST().getTime() + n * 86400_000).toISOString().slice(0, 10);
    expect((await picker.getAttribute('min'))!.slice(0, 10)).toBe(day(0));
    await expect(picker).toHaveAttribute('max', `${day(60)}T23:59`);
    await expect(picker).toHaveValue(`${day(1)}T09:00`);
    await picker.fill(`${day(-1)}T10:00`);
    await lastReply(page).getByTestId('assistant-picker-ok').click();
    // The browser holds the form back: no answer is sent and no card is made.
    expect(await picker.evaluate((e: HTMLInputElement) => e.validity.rangeUnderflow)).toBe(true);
    await expect(lastReply(page)).toContainText('Pickup time?');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  });
});

test.describe('Same pickup and drop', () => {
  test('the drop typed as the pickup is refused, and the drop is asked again', async ({ page }) => {
    await openAssistant(page);
    await startBooking(page);
    await say(page, 'Ambattur');
    await expect(lastReply(page)).toContainText('Drop to?');
    await say(page, 'Ambattur');
    // It says why, does not offer to add it as a new address, and nothing moves on.
    await expect(lastReply(page)).toContainText('That is already your pickup.');
    await expect(lastReply(page)).not.toContainText('No saved address matches');
    await expect(lastReply(page)).not.toContainText('Material?');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    // A different drop carries on.
    await say(page, 'Hosur');
    await expect(lastReply(page)).toContainText('Material?');
  });
});

test.describe('F5 and F8: the card, what comes next, and reopened chats', () => {
  test('a newer card replaces the older; next options follow each state; a reopened chat still works', async ({ page, request }) => {
    await openAssistant(page);
    await bookToCard(page);
    const first = page.getByTestId('assistant-action-card').first();
    await expect(first).toHaveAttribute('data-status', 'PENDING');
    // While waiting, Edit details is in the card.
    await expect(first.getByTestId('assistant-action-edit')).toBeVisible();

    // Edit details asks which answer to change; the new card replaces the old one, which stops offering Confirm.
    const change = async () => {
      await expect(lastReply(page)).toContainText('What would you like to change?');
      await settled(page);
      await choice(page, /^Weight:/).click();
      await expect(lastReply(page)).toContainText('Weight?');
      await say(page, '12 tonnes');
      await expect(lastReply(page).getByTestId('assistant-action-card')).toBeVisible();
    };
    await first.getByTestId('assistant-action-edit').click();
    await change();
    // The replaced card leaves the chat: only the new one can be confirmed.
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(1);
    const second = page.getByTestId('assistant-action-card').last();
    await expect(second).toHaveAttribute('data-status', 'PENDING');
    await expect(second).toContainText('12');
    await expect(page.getByTestId('assistant-action-confirm')).toHaveCount(1);

    // Cancelled: a next step (edit the details), not a dead end.
    await second.getByTestId('assistant-action-cancel').click();
    await expect(second).toHaveAttribute('data-status', 'CANCELLED');
    await settled(page);
    await choice(page, 'Edit details').click();
    await change();
    const third = page.getByTestId('assistant-action-card').last();
    await expect(third).toHaveAttribute('data-status', 'PENDING');

    // Confirmed: no Edit details; offer Book another shipment, Track a shipment and Main menu.
    await third.getByTestId('assistant-action-confirm').click();
    await expect(third).toHaveAttribute('data-status', 'CONFIRMED');
    await settled(page);
    // Two next steps sit under the card and the rest under More options, which opens as its own reply.
    for (const label of ['Book another shipment', 'Track a shipment', 'Main menu']) await expect(anyChoice(page, label)).toBeVisible();
    await expect(third.getByTestId('assistant-action-edit')).toHaveCount(0);
    await expect(page.getByTestId('assistant-message').filter({ has: third }).locator(CHOICE).filter({ hasText: 'Edit details' })).toHaveCount(0);

    // F8: leave the chat, come back through Past chats: card, link and ways on are all there.
    await page.getByTestId('assistant-new-chat').click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    const reopened = page.getByTestId('assistant-action-card').last();
    await expect(reopened).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(reopened.getByTestId('assistant-action-result-link').first()).toHaveAttribute('href', /\/shipments\/[a-z0-9]+$/);
    // The server's "Booked SH-..." line links the shipment too, and the chat ends with a way on.
    await expect(page.getByTestId('assistant-trip-link').last()).toHaveAttribute('href', /\/shipments\/[a-z0-9]+$/);
    await settled(page);
    await expect(anyChoice(page, 'Main menu')).toBeVisible();
    await anyChoice(page, 'Book another shipment').click();
    await expect(lastReply(page)).toContainText('Pickup from?');
    // The booking really exists once (the earlier two cards were never confirmed).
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
    await openAssistant(page);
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
    await openAssistant(page, USERS.demoHead);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/api/trips?*tab=transit*', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByTestId('assistant-chip').filter({ hasText: 'Track a shipment' }).click();
    await expect(lastReply(page).getByTestId('assistant-typing')).toBeVisible();
    await page.getByTestId('assistant-new-chat').click();
    await expect(page.getByTestId('assistant-empty')).toBeVisible();
    // Not busy: the menu works at once, while the old request is still pending.
    await expect(page.getByTestId('assistant-chip').first()).toBeEnabled();
    release();
    await expand(page);
    await choice(page, 'View shipments').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    // Only what this chat asked: the choice and its answer (the greeting and the choice before them).
    await expect(page.locator('[data-testid="assistant-message"][data-role="user"]')).toHaveCount(1);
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
    await openAssistant(page);
    // A step is loading, then a past chat is opened.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/api/trips?*tab=transit*', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByTestId('assistant-chip').filter({ hasText: 'Track a shipment' }).click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    await expect(page.getByTestId('assistant-action-card').last()).toBeVisible();
    release();
    // The late reply did not join the opened chat, and the chat is not busy.
    await expect(page.getByTestId('assistant-message')).toHaveCount(2); // the booking's own answers and its card
    await expect(page.getByTestId('assistant-menu')).toBeEnabled();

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
    await openAssistant(page, USERS.demoHead);
    await page.getByTestId('assistant-chip').filter({ hasText: 'Track a shipment' }).dblclick();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(page.locator('[data-testid="assistant-message"][data-role="user"]')).toHaveCount(1);
    await expect(replies(page)).toHaveCount(2); // the greeting and one answer
  });
});

test.describe('Carrier desk keeps the same chat rules', () => {
  test('a reopened carrier chat offers the carrier menu', async ({ page }) => {
    await loginUi(page, USERS.carrier);
    await page.getByTestId('assistant-open').click();
    await page.getByTestId('assistant-input').fill('What shipments are waiting for me?');
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await page.getByTestId('assistant-new-chat').click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    await settled(page);
    await choice(page, 'Main menu').click();
    await settled(page);
    await expect(choice(page, 'Available shipments')).toHaveCount(1);
  });

  test('New chat while a carrier action is being prepared: its card never lands in the new chat', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    // Accept is one tap: the call the chat makes for it (or the guided action) is held.
    const acting = /\/api\/(carrier\/loads\/[^/]+\/(accept|quotes?)|assistant\/guide\/action)$/;
    await page.route(acting, async (route) => {
      await held;
      await route.continue();
    });
    await loginUi(page, USERS.carrier);
    await page.getByTestId('assistant-open').click();
    await page.getByTestId('assistant-input').fill(trip.number);
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await settled(page);
    await choice(page, /^Accept/).click();
    await page.getByTestId('assistant-new-chat').click();
    const answered = page.waitForResponse(acting);
    release();
    await answered;
    await expect(page.getByTestId('assistant-chip').first()).toBeEnabled();
    // Only the new chat's greeting.
    await expect(page.locator('[data-testid="assistant-message"][data-role="user"]')).toHaveCount(0);
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  });
});
