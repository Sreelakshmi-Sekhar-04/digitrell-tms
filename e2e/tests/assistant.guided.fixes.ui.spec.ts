import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { book, bookPune, refs, tomorrow } from './trips.helpers';
import { choose, offered, openAssistant as openChat, say } from './chat.helpers';
import * as chat from './chat.helpers';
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
  await page.getByTestId('assistant-chip').filter({ hasText: 'Book a shipment' }).click();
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

test.describe('F5 and F8: the card, what comes next, and reopened chats', () => {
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
        material: 'Wheat atta', packageQty: '10',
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
    await openChat(page, USERS.demoHead);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/api/trips?*tab=transit*', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByTestId('assistant-chip').filter({ hasText: 'Track a shipment' }).click();
    await expect(lastReply(page).getByTestId('assistant-typing')).toContainText('Looking up your shipments');
    await page.getByTestId('assistant-new-chat').click();
    await expect(page.getByTestId('assistant-empty')).toBeVisible();
    // Not busy: the menu works at once, while the old request is still pending.
    await expect(page.getByTestId('assistant-chip').first()).toBeEnabled();
    release();
    await choose(page, 'View shipments');
    // The new chat holds its greeting, the More options list, the choice and its answer: nothing from the old request.
    await expect(page.getByTestId('assistant-message')).toHaveCount(4);
    await expect(page.getByTestId('assistant-panel')).not.toContainText('on the road');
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
          reportingAt: `${tomorrow()}T09:00`, truckType: '32ft MXL', material: 'Wheat atta', packageQty: '10', packageUnit: 'Cartons',
          weight, weightUnit: 'tonnes', sourcingMode: 'Broadcast',
        },
      });
      expect(res.status(), await res.text()).toBe(200);
      ids.push(((await res.json()) as { conversationId: string }).conversationId);
    }
    await openChat(page, USERS.shipperHead);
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
    await openChat(page, USERS.demoHead);
    await page.getByTestId('assistant-chip').filter({ hasText: 'Track a shipment' }).dblclick();
    await expect(lastReply(page)).toContainText(/on the road/);
    await expect(page.locator('[data-testid="assistant-message"][data-role="user"]')).toHaveCount(1);
    await expect(replies(page)).toHaveCount(2); // the greeting and one answer
  });
});

test.describe('Carrier desk keeps the same chat rules', () => {
  test('a reopened carrier chat offers the carrier menu', async ({ page }) => {
    await openChat(page, USERS.carrier);
    await say(page, 'What shipments are waiting for me?');
    await page.getByTestId('assistant-new-chat').click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    await expect(page.getByTestId('assistant-panel')).toContainText('What shipments are waiting for me?');
    await choose(page, 'Main menu');
    await expect((await offered(page, 'Available shipments')).first()).toBeVisible();
  });

  test('New chat while a carrier action is under way: its answer never lands in the new chat', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    // Accept is one tap (d5e1fea): hold the request itself.
    await page.route('**/carrier/loads/*/accept', async (route) => {
      await held;
      await route.continue();
    });
    await openChat(page, USERS.carrier);
    await say(page, trip.number);
    await lastReply(page).getByTestId('assistant-chip').filter({ hasText: /^Accept/ }).click();
    await page.getByTestId('assistant-new-chat').click();
    const answered = page.waitForResponse('**/carrier/loads/*/accept');
    release();
    await answered;
    await expect(page.getByTestId('assistant-chip').first()).toBeEnabled();
    await expect(page.getByTestId('assistant-message')).toHaveCount(1); // the new chat's greeting only
    await expect(page.getByTestId('assistant-panel')).not.toContainText(trip.number);
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  });
});

// ---------- the same fixes through today's short booking ----------

const toCard = async (page: Page) => {
  await chat.startBooking(page, USERS.shipperHead);
  await chat.bookToCard(page, { pickup: LANE_A.pickup, drop: LANE_A.drop, material: 'Wheat atta', weight: '14 tonnes' });
};

test.describe('F1: past trips of a route', () => {
  test('the same shipment typed with other capitals or spaces is offered once', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    for (const name of ['steel', 'Steel', '  STEEL ']) await book(anita, r, { materials: [{ name, packageQty: 5, packageUnit: 'Cartons' }], weightTonnes: 5 });
    const q = new URLSearchParams({ pickup: LANE_A.pickup, drop: LANE_A.drop });
    const { recent } = (await (await anita.get(`/assistant/guide/route-templates?${q}`)).json()) as { recent: { values: { material: string; weight: number | string } }[] };
    expect(recent.filter((x) => x.values.material.trim().toLowerCase() === 'steel')).toHaveLength(1);
    expect(recent.length).toBeLessThanOrEqual(3);
    await chat.startBooking(page, USERS.shipperHead);
    await chat.choose(page, LANE_A.pickup);
    await chat.choose(page, LANE_A.drop);
    await chat.asked(page, 'Your past trips on this route:');
    await expect(await chat.offered(page, /^\s*steel\s*·/i)).toHaveCount(1);
  });
});

test.describe('F4: a tall card is shown from its start', () => {
  test.use({ viewport: { width: 1280, height: 480 } });
  test('the booking card is taller than the view: its first line stays in view', async ({ page }) => {
    await toCard(page);
    const reply = chat.lastReply(page);
    await expect(reply).toHaveAttribute('data-status', 'done');
    const body = (await page.getByTestId('assistant-body').boundingBox())!;
    expect((await reply.boundingBox())!.height).toBeGreaterThan(body.height - 24);
    await expect.poll(async () => (await reply.boundingBox())!.y - body.y).toBeGreaterThanOrEqual(-2);
    await expect.poll(async () => (await reply.boundingBox())!.y - body.y).toBeLessThan(40);
  });
});

test.describe('F7: no past dates or times', () => {
  test('the pickup input starts today (India), reaches 60 days, and a past time or day is refused', async ({ page }) => {
    await chat.startBooking(page, USERS.shipperHead);
    await chat.choose(page, LANE_A.pickup);
    await chat.choose(page, LANE_A.drop);
    await chat.say(page, 'Wheat atta');
    await chat.say(page, '14 tonnes');
    const today = IST().toISOString().slice(0, 10);
    const last = new Date(IST().getTime() + 60 * 86400_000).toISOString().slice(0, 10);
    const yesterday = new Date(IST().getTime() - 86400_000).toISOString().slice(0, 10);
    const picker = chat.lastReply(page).getByTestId('assistant-picker');
    await expect(picker).toHaveAttribute('min', new RegExp(`^${today}`));
    await expect(picker).toHaveAttribute('max', new RegExp(`^${last}`));
    await picker.fill(`${yesterday}T09:00`);
    await chat.lastReply(page).getByTestId('assistant-picker-ok').click();
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    // Refused by the input itself or by the chat; a good day then goes through.
    await chat.lastReply(page).getByTestId('assistant-picker').fill(`${new Date(IST().getTime() + 86400_000).toISOString().slice(0, 10)}T09:00`);
    await chat.lastReply(page).getByTestId('assistant-picker-ok').click();
    await expect(chat.summary(page)).toHaveAttribute('data-status', 'PENDING');
    // The same rule on the card.
    const when = chat.summary(page).locator('[data-testid="summary-edit"][data-key="pickupDate"]').first();
    await when.click();
    const input = chat.summary(page).getByTestId('summary-editor').locator('input[type="datetime-local"]');
    await expect(input).toHaveAttribute('min', `${today}T00:00`);
    await expect(input).toHaveAttribute('max', `${last}T23:59`);
    await input.fill(`${yesterday}T09:00`);
    await chat.summary(page).getByTestId('summary-save').click();
    await expect(chat.summary(page).getByTestId('summary-error')).toBeVisible();
    await expect(chat.summary(page).getByTestId('summary-editor')).toBeVisible();
    // Midnight today has already passed in India.
    await input.fill(`${today}T00:00`);
    await chat.summary(page).getByTestId('summary-save').click();
    await expect(chat.summary(page).getByTestId('summary-error')).toBeVisible();
    await expect(chat.summary(page).getByTestId('summary-editor')).toBeVisible();
  });
});

test.describe('F5 and F8: the card, what comes next, and reopened chats', () => {
  test('a changed booking leaves one live card; next options follow each state; a reopened chat still works', async ({ page }) => {
    await toCard(page);
    const card = chat.summary(page);
    await expect(card.getByTestId('assistant-action-edit')).toBeVisible();
    await expect(page.getByTestId('assistant-menu')).toBeVisible();
    await expect(chat.lastReply(page).getByText('Change details')).toHaveCount(0);
    await chat.changeLine(page, 'weight', (e) => e.getByLabel('Weight', { exact: true }).fill('15'));
    await expect(chat.line(page, 'Weight')).toContainText('15 t');
    await expect(page.getByTestId('assistant-action-confirm')).toHaveCount(1);

    await chat.confirmBooking(page);
    for (const name of ['Book another shipment', 'Track a shipment']) await expect(page.getByTestId('assistant-chip').filter({ hasText: name }).last()).toBeVisible();
    await expect(chat.lastReply(page).getByText('Edit details')).toHaveCount(0);

    await page.getByTestId('assistant-new-chat').click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').first().click();
    const reopened = page.getByTestId('assistant-action-card').last();
    await expect(reopened).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(reopened.getByTestId('assistant-action-result-link').first()).toHaveAttribute('href', /\/shipments\/[a-z0-9]+$/);
    await expect(page.getByTestId('assistant-trip-link').last()).toHaveAttribute('href', /\/shipments\/[a-z0-9]+$/);
    const again = page.getByTestId('assistant-message').filter({ has: reopened }).getByTestId('assistant-chip').filter({ hasText: 'Book another shipment' });
    await again.click();
    await chat.asked(page, 'Pickup from?');
  });
});
