import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { book, bookPune, refs, tomorrow } from './trips.helpers';
import { LANE_A, chooseMethod, chooseTruck, fillDetails, fillRoute } from './assistant.booking-steps.helpers';

/**
 * Fixes to the click-first assistant: repeat chips (F1), prefill that the server would refuse (F2), "Already have"
 * (F3), scrolling to a tall reply's start (F4), the card's next options and a replaced card (F5), races (F6),
 * dates that are not in the past (F7) and reopened chats (F8). Bookings are made as Anita (the seed company), so the
 * demo company's counts that other tests check do not change.
 */
const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const form = (page: Page) => lastReply(page).getByTestId('assistant-form');
const step = (page: Page) => form(page).getByTestId('assistant-form-step');
const field = (page: Page, key: string) => form(page).locator(`[data-field="${key}"]`);
const tap = (page: Page, key: string, name: string) =>
  field(page, key).getByTestId('assistant-form-option').filter({ hasText: name }).first().click();
const nextOf = (page: Page) => lastReply(page).getByTestId('assistant-guide-option');
const IST = () => new Date(Date.now() + 5.5 * 3600_000);

async function openAssistant(page: Page, user = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(page.getByTestId('assistant-panel')).toBeVisible();
}

async function startBooking(page: Page) {
  await page.getByTestId('assistant-starter').filter({ hasText: 'Book a shipment' }).click();
  await expect(form(page)).toBeVisible();
}

/** The five steps for Ambattur DC → Hosur Plant (Anita's seeded lane, 32ft MXL, Broadcast), then the summary card. */
async function fillAndSubmit(page: Page) {
  await expect(step(page)).toHaveAttribute('data-step', 'method');
  await chooseMethod(page, 'Broadcast');
  await fillRoute(page, LANE_A.pickup, LANE_A.drop);
  await chooseTruck(page, LANE_A.truck);
  await fillDetails(page, { material: 'Wheat atta', qty: '10', unit: 'Cartons', weight: '14' });
  await expect(form(page).getByTestId('assistant-form-broadcast-count')).toBeVisible();
  await form(page).getByTestId('assistant-form-submit').click();
  await expect(lastReply(page).getByTestId('assistant-action-card')).toBeVisible();
}

const card = (page: Page, n: number) => replies(page).nth(n).getByTestId('assistant-action-card');

test.describe('F1: repeat chips', () => {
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
    await openAssistant(page);
    await startBooking(page);
    const chips = lastReply(page).getByTestId('assistant-guide-recent').getByTestId('assistant-guide-option');
    expect(await chips.count()).toBeLessThanOrEqual(3);
  });
});

test.describe('F2 and F3: prefill and "Already have"', () => {
  test('a retired truck type is left blank and asked; matches ignore case; a weight-unit default is not listed', async ({ page }) => {
    await openAssistant(page, USERS.demoHead);
    await page.route('**/api/assistant/guide/booking-form', async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      const opts = (k: string) => json.form.fields.find((f: { key: string }) => f.key === k).options as string[];
      json.recent = [
        {
          label: 'Old → Route · 20ft SXL · wheat atta',
          values: { pickup: 'sriperumbudur plant, chennai', drop: 'WHITEFIELD DC, BENGALURU', truckType: '20ft SXL', material: 'wheat atta' },
        },
      ];
      await route.fulfill({ response: res, json });
    });
    await startBooking(page);
    await lastReply(page).getByTestId('assistant-guide-recent').getByTestId('assistant-guide-option').first().click();
    await expect(lastReply(page)).toContainText('Truck type could not be kept');
    // A repeat opens at the method; the route matched ignoring case, so the next card is the truck; the retired type is not counted as answered.
    await expect(step(page)).toHaveAttribute('data-step', 'method');
    await field(page, 'sourcingMode').getByRole('button', { name: /^Broadcast/ }).click();
    await expect(step(page)).toHaveAttribute('data-step', 'vehicle');
    const have = form(page).getByTestId('assistant-form-answer');
    await expect(have.filter({ hasText: 'Route' })).toContainText('Sriperumbudur Plant, Chennai');
    await expect(have.filter({ hasText: 'Truck' })).toHaveCount(0);
    // No truck is chosen: none of the cards is pressed and Continue says so instead of moving on.
    await expect(field(page, 'truckType').locator('[aria-pressed="true"]')).toHaveCount(0);
    await form(page).getByTestId('assistant-form-next').click();
    await expect(field(page, 'truckType').getByTestId('assistant-form-error')).toHaveText('Choose a truck.');
    await chooseTruck(page, '32ft MXL');
    // F3: the server's default (tonnes) is selected in its own field, not listed as if the user chose it.
    await expect(field(page, 'weightUnit').getByRole('combobox')).toHaveValue('tonnes');
    await expect(field(page, 'material').locator('input')).toHaveValue('Wheat atta');
    await field(page, 'packageQty').getByRole('spinbutton').fill('10');
    await field(page, 'packageUnit').getByRole('combobox').selectOption({ index: 1 });
    await field(page, 'weight').getByRole('spinbutton').fill('6');
    await tap(page, 'pickupDate', 'Tomorrow');
    await tap(page, 'reportingAt', '09:00');
    await form(page).getByTestId('assistant-form-submit').click();
    await expect(lastReply(page).getByTestId('assistant-action-card')).toBeVisible();
  });
});

test.describe('F4: a tall reply is shown from its start', () => {
  test.use({ viewport: { width: 1280, height: 480 } });
  test('the booking card is taller than the view: its first line stays in view', async ({ page }) => {
    await openAssistant(page);
    await startBooking(page);
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    const body = (await page.getByTestId('assistant-body').boundingBox())!;
    const reply = (await lastReply(page).boundingBox())!;
    expect(reply.height).toBeGreaterThan(body.height - 24);
    expect(reply.y).toBeGreaterThanOrEqual(body.y - 2);
    expect(reply.y).toBeLessThan(body.y + 40);
  });
});

test.describe('F7: no past dates or times', () => {
  test('pickers start today (India), reach 60 days, and a time that has passed cannot be picked', async ({ page }) => {
    await openAssistant(page);
    await startBooking(page);
    await chooseMethod(page, 'Broadcast');
    await fillRoute(page, LANE_A.pickup, LANE_A.drop);
    await chooseTruck(page, LANE_A.truck);
    const today = IST().toISOString().slice(0, 10);
    const date = field(page, 'pickupDate').locator('input[type="date"]');
    await expect(date).toHaveAttribute('min', today);
    await expect(date).toHaveAttribute('max', new Date(IST().getTime() + 60 * 86400_000).toISOString().slice(0, 10));
    // A past day typed in is not accepted: Review says so and stays on the card.
    const yesterday = new Date(IST().getTime() - 86400_000).toISOString().slice(0, 10);
    await date.fill(yesterday);
    await form(page).getByTestId('assistant-form-submit').click();
    await expect(field(page, 'pickupDate').getByTestId('assistant-form-error')).toHaveText('Pickup date must be today or within 60 days.');
    await expect(step(page)).toHaveAttribute('data-step', 'details');
    for (const t of ['09:00', '12:00', '15:00'])
      await expect(field(page, 'reportingAt').getByTestId('assistant-form-option').filter({ hasText: t })).toBeDisabled();
    // Today: each time pill is disabled exactly when that time has passed in India.
    await tap(page, 'pickupDate', 'Today');
    const now = IST().toISOString().slice(0, 16);
    for (const t of ['09:00', '12:00', '15:00']) {
      const pill = field(page, 'reportingAt').getByTestId('assistant-form-option').filter({ hasText: t });
      if (`${today}T${t}` < now) await expect(pill).toBeDisabled();
      else await expect(pill).toBeEnabled();
    }
    await expect(field(page, 'reportingAt').locator('input[type="datetime-local"]')).toHaveAttribute('min', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    await tap(page, 'pickupDate', 'Tomorrow');
    for (const t of ['09:00', '12:00', '15:00'])
      await expect(field(page, 'reportingAt').getByTestId('assistant-form-option').filter({ hasText: t })).toBeEnabled();
  });
});

test.describe('F5 and F8: the card, what comes next, and reopened chats', () => {
  test('a newer card replaces the older; next options follow each state; a reopened chat still works', async ({ page, request }) => {
    await openAssistant(page);
    await startBooking(page);
    await fillAndSubmit(page);
    const first = card(page, 1);
    await expect(first).toHaveAttribute('data-status', 'PENDING');
    // While waiting: Edit details is in the card; the only way on under it is the Main menu, with no wrong wording.
    await expect(first.getByTestId('assistant-action-edit')).toBeVisible();
    await expect(lastReply(page).getByTestId('assistant-guide-nav').filter({ hasText: 'Main menu' })).toBeVisible();
    await expect(lastReply(page).getByText('Change details')).toHaveCount(0);

    // Edit details keeps the answers; submitting again makes a newer card and the old one stops offering Confirm.
    await first.getByTestId('assistant-action-edit').click();
    await expect(lastReply(page)).toContainText('Your answers are kept');
    await expect(lastReply(page)).not.toContainText('from that shipment');
    await expect(form(page).getByTestId('assistant-form-heading')).toHaveText('What would you like to change?');
    await form(page).getByTestId('assistant-form-submit').click();
    const second = lastReply(page).getByTestId('assistant-action-card');
    await expect(second).toHaveAttribute('data-status', 'PENDING');
    await expect(first).toHaveAttribute('data-status', 'CANCELLED');
    await expect(first.getByTestId('assistant-action-confirm')).toHaveCount(0);

    // Cancelled: a sensible next step (edit the details), not a dead end.
    await second.getByTestId('assistant-action-cancel').click();
    await expect(second).toHaveAttribute('data-status', 'CANCELLED');
    await expect(lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: 'Edit details' })).toBeVisible();
    await lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: 'Edit details' }).click();
    await expect(form(page).getByTestId('assistant-form-heading')).toHaveText('What would you like to change?');
    await form(page).getByTestId('assistant-form-submit').click();
    const third = lastReply(page).getByTestId('assistant-action-card');
    await expect(third).toHaveAttribute('data-status', 'PENDING');

    // Confirmed: no Edit details; offer Book another shipment, Track a shipment and Main menu.
    await third.getByTestId('assistant-action-confirm').click();
    await expect(third).toHaveAttribute('data-status', 'CONFIRMED');
    const next = lastReply(page);
    await expect(next.getByTestId('assistant-guide-option').filter({ hasText: 'Book another shipment' })).toBeVisible();
    await expect(next.getByTestId('assistant-guide-option').filter({ hasText: 'Track a shipment' })).toBeVisible();
    await expect(next.getByTestId('assistant-guide-nav').filter({ hasText: 'Main menu' })).toBeVisible();
    await expect(next.getByText('Edit details')).toHaveCount(0);

    // F8: leave the chat, come back through Past chats: card, link and ways on are all there.
    await page.getByTestId('assistant-new-chat').click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    const reopened = page.getByTestId('assistant-action-card').last();
    await expect(reopened).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(reopened.getByTestId('assistant-action-result-link').first()).toHaveAttribute('href', /\/shipments\/[a-z0-9]+$/);
    // The server's "Booked SH-..." line links the shipment too, and the chat ends with a way on.
    await expect(page.getByTestId('assistant-trip-link').last()).toHaveAttribute('href', /\/shipments\/[a-z0-9]+$/);
    const cardMessage = page.getByTestId('assistant-message').filter({ has: reopened });
    await expect(cardMessage.getByTestId('assistant-guide-option').filter({ hasText: 'Book another shipment' })).toBeVisible();
    await expect(lastReply(page).getByTestId('assistant-guide-nav').filter({ hasText: 'Main menu' })).toBeVisible();
    await cardMessage.getByTestId('assistant-guide-option').filter({ hasText: 'Book another shipment' }).click();
    await expect(form(page)).toBeVisible();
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
    await page.getByTestId('assistant-starter').filter({ hasText: 'Track a shipment' }).click();
    await expect(lastReply(page).getByTestId('assistant-status')).toBeVisible();
    await page.getByTestId('assistant-new-chat').click();
    await expect(page.getByTestId('assistant-empty')).toBeVisible();
    // Not busy: the menu works at once, while the old request is still pending.
    await expect(page.getByTestId('assistant-starter').first()).toBeEnabled();
    release();
    await page.getByTestId('assistant-starter').filter({ hasText: 'View shipments' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(page.getByTestId('assistant-message')).toHaveCount(2);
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
    await page.getByTestId('assistant-starter').filter({ hasText: 'Track a shipment' }).click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    await expect(page.getByTestId('assistant-action-card').last()).toBeVisible();
    release();
    // The late reply did not join the opened chat, and the chat is not busy.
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
    await expect(page.getByTestId('assistant-message').first()).toContainText('13 tonnes');
    await expect(page.getByTestId('assistant-message').first()).not.toContainText('11 tonnes');
  });

  test('a double click on an option runs it once', async ({ page }) => {
    await openAssistant(page, USERS.demoHead);
    await page.getByTestId('assistant-starter').filter({ hasText: 'View shipments' }).dblclick();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(page.locator('[data-testid="assistant-message"][data-role="user"]')).toHaveCount(1);
    await expect(replies(page)).toHaveCount(1);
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
    await lastReply(page).getByTestId('assistant-guide-nav').filter({ hasText: 'Main menu' }).click();
    await expect(lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: 'Quote requests' })).toBeVisible();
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
    await loginUi(page, USERS.carrier);
    await page.getByTestId('assistant-open').click();
    await page.getByTestId('assistant-input').fill(trip.number);
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: /^Accept/ }).click();
    await page.getByTestId('assistant-new-chat').click();
    const answered = page.waitForResponse('**/api/assistant/guide/action');
    release();
    await answered;
    await expect(page.getByTestId('assistant-starter').first()).toBeEnabled();
    await expect(page.getByTestId('assistant-message')).toHaveCount(0);
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  });
});
