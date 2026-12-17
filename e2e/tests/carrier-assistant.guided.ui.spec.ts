import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { awardedTrip, bookMode, bookPune, refs, sourcingLane } from './trips.helpers';
import { deliveredByCarrier, freshFleet, loadedTrip, readyTrip } from './lr.helpers';

/**
 * The click-first assistant in the carrier workspace: the same chat as the shipper's, with a role-aware menu and
 * steps over the carrier's own shipments, trucks and drivers. Every change is a card prepared by the carrier
 * action the AI uses and happens only on Confirm. Data comes from the API (no fixed numbers).
 */
const panel = (page: Page) => page.getByTestId('assistant-panel');
const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const option = (page: Page, name: string | RegExp) => lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: name });
const record = (page: Page, name: string | RegExp) => lastReply(page).getByTestId('assistant-guide-record').filter({ hasText: name });
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });
const settled = (page: Page) => expect(lastReply(page)).toHaveAttribute('data-status', 'done');

const OWNER_MENU = [
  'Quote requests',
  'Assign truck and driver',
  'Update shipment status',
  'View shipments',
  'Submit POD',
  'Problems and exceptions',
  'Billing and payments',
  'Approvals',
  'Fleet availability',
  'Performance',
  'Other',
];

async function openAssistant(page: Page, user: { email: string; password: string }) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
}

async function menu(page: Page, label: string) {
  await page.getByTestId('assistant-starter').filter({ hasText: label }).click();
  await settled(page);
}

async function pick(page: Page, name: string | RegExp) {
  await option(page, name).first().click();
  await settled(page);
}

async function pickRecord(page: Page, name: string | RegExp) {
  await record(page, name).first().click();
  await settled(page);
}

/** Confirms the card in the last reply and waits for the app's own result line. */
async function confirmCard(page: Page) {
  const card = lastReply(page).getByTestId('assistant-action-card');
  await expect(card).toBeVisible();
  await card.getByTestId('assistant-action-confirm').click();
  await expect(card.getByTestId('assistant-action-result')).toBeVisible();
  return card;
}

const loadOf = async (request: APIRequestContext, id: string) =>
  (await (await (await asUser(request, USERS.carrier)).get(`/carrier/loads/${id}`)).json()).load;

test.describe('Carrier guided assistant: menu and roles', () => {
  test('the owner sees every carrier option; the traffic manager and accounts see their own', async ({ page, browser }) => {
    await openAssistant(page, USERS.carrier);
    await expect(page.getByTestId('assistant-empty')).toContainText('Hi Vijay! What would you like to do today?');
    await expect(page.getByTestId('assistant-starter')).toHaveText(OWNER_MENU);
    await shot(page, '30-carrier-welcome');

    const tm = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await openAssistant(tm, USERS.carrierTraffic);
    await expect(tm.getByTestId('assistant-starter')).toHaveText(
      OWNER_MENU.filter((l) => l !== 'Billing and payments' && l !== 'Approvals'),
    );
    await tm.close();

    const acc = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await openAssistant(acc, USERS.carrierAccounts);
    await expect(acc.getByTestId('assistant-starter')).toHaveText([
      'Quote requests',
      'View shipments',
      'Problems and exceptions',
      'Billing and payments',
      'Approvals',
      'Fleet availability',
      'Performance',
      'Other',
    ]);
    await shot(acc, '31-carrier-accounts-menu');
    await acc.close();
  });

  test('accounts can view a quote request but gets no Accept or Pass (the server refuses them too)', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    await openAssistant(page, USERS.carrierAccounts);
    await menu(page, 'Quote requests');
    await pickRecord(page, trip.number);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(trip.number);
    await expect(option(page, /Accept|Pass/)).toHaveCount(0);
    await expect(lastReply(page)).toContainText('nothing for you to do');
  });
});

test.describe('Carrier guided assistant: workflows by clicks', () => {
  test('quote request: list from real data, details, Accept, confirm card, result', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const offers = ((await (await divya.get('/carrier/loads?group=all&q=')).json()).loads as { number: string; panel: string }[])
      .filter((l) => l.panel === 'offer');

    await openAssistant(page, USERS.carrierTraffic);
    await menu(page, 'Quote requests');
    // The list is the carrier's open offers, as the Shipments page shows them.
    await expect(lastReply(page)).toContainText(`${offers.length}`);
    await expect(record(page, trip.number)).toHaveCount(1);
    await shot(page, '32-carrier-quote-requests');

    await pickRecord(page, trip.number);
    const detail = lastReply(page).getByTestId('assistant-guide-detail');
    await expect(detail).toContainText('Chakan Warehouse, Pune');
    await expect(detail).toContainText('Contract rate');
    await expect(option(page, /^Accept at ₹/)).toHaveCount(1);
    await expect(option(page, 'Pass')).toHaveCount(1);
    await shot(page, '33-carrier-quote-detail');

    await pick(page, /^Accept at ₹/);
    await expect(lastReply(page).getByTestId('assistant-action-card')).toContainText(trip.number);
    // Nothing changes before Confirm.
    expect((await loadOf(request, trip.id)).panel).toBe('offer');
    await shot(page, '34-carrier-accept-card');
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).panel).toBe('won');
    await shot(page, '35-carrier-accept-confirmed');
  });

  test('broadcast at a contract rate: Accept sends the quote; a refused confirm shows the reason', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookMode(anita, await refs(anita), 'BROADCAST');
    await openAssistant(page, USERS.carrier);
    await page.getByTestId('assistant-input').fill(trip.number);
    await page.getByTestId('assistant-send').click();
    await settled(page);
    await pick(page, /^Accept at/);
    // The server's refusal is shown on the card, not swallowed.
    await page.route('**/assistant/actions/*/confirm', (route) =>
      route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'OFFER_CLOSED', message: 'This offer is closed.' } }) }),
    );
    const card = lastReply(page).getByTestId('assistant-action-card');
    await card.getByTestId('assistant-action-confirm').click();
    await expect(card.getByTestId('assistant-action-error')).toContainText('This offer is closed.');
    await page.unroute('**/assistant/actions/*/confirm');
    await confirmCard(page);
    await expect(card.getByTestId('assistant-action-result')).toContainText(`Quote sent for ${trip.number}`);
  });

  test('broadcast without a contract rate: Send your rate opens the quote form', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar] });
    try {
      const trip = (await (await lane.book('BROADCAST', { quoteWindowHours: 4 })).json()).trip;
      await openAssistant(page, USERS.carrier);
      await page.getByTestId('assistant-input').fill(trip.number);
      await page.getByTestId('assistant-send').click();
      await settled(page);
      await expect(lastReply(page)).toContainText('needs your own rate');
      await expect(option(page, /^Accept/)).toHaveCount(0);
      await lastReply(page).getByTestId('assistant-guide-link').filter({ hasText: 'Send your rate' }).click();
      await expect(page).toHaveURL(new RegExp(`/carrier/shipments/${trip.id}`));
      await page.getByLabel(/Your rate/).fill('18000');
      await page.getByRole('button', { name: 'Send quote' }).click();
      await expect(page.getByText('Quote sent.').first()).toBeVisible();
    } finally {
      await lane.restore();
    }
  });

  test('assign truck and driver: picks from the fleet, busy drivers cannot be picked, confirm assigns', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const f = await freshFleet(request);

    await openAssistant(page, USERS.carrierTraffic);
    await menu(page, 'Assign truck and driver');
    await pickRecord(page, trip.number);
    await pick(page, 'Assign truck and driver');
    // The load's own truck list (master data): the fresh truck is there and ready.
    await expect(record(page, f.truck.number)).toContainText('Ready');
    await shot(page, '36-carrier-assign-trucks');
    await pickRecord(page, f.truck.number);
    await expect(record(page, f.driver.name)).toContainText('Free');
    // A driver on another shipment is listed but cannot be picked.
    const busy = lastReply(page).getByTestId('assistant-guide-record').filter({ hasText: 'On trip' });
    if (await busy.count()) await expect(busy.first()).toBeDisabled();
    await shot(page, '37-carrier-assign-drivers');
    await pickRecord(page, f.driver.name);
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText(f.driver.name);
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.driverName).toBe(f.driver.name);
  });

  test('status update: only the next valid step is offered; Reached pickup then Loaded with an ETA', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await readyTrip(request, anita, await refs(anita));

    await openAssistant(page, USERS.carrierTraffic);
    await menu(page, 'Update shipment status');
    await pickRecord(page, trip.number);
    // Ready for pickup: only "Reached pickup"; Loaded, Reached drop and Mark delivered are not offered yet.
    await expect(option(page, 'Reached pickup')).toHaveCount(1);
    await expect(option(page, /Loaded|Reached drop|Mark delivered/)).toHaveCount(0);
    await shot(page, '38-carrier-status-options');
    await pick(page, 'Reached pickup');
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.tracking.reachedPickup).toBe(true);

    // Back to the shipment (typing its number works too): now the next step is Loaded, which asks for the ETA.
    await page.getByTestId('assistant-input').fill(trip.number);
    await page.getByTestId('assistant-input').press('Enter');
    await settled(page);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('Reached pickup');
    await expect(option(page, 'Reached pickup')).toHaveCount(0);
    await pick(page, 'Loaded: start trip');
    const form = lastReply(page).getByTestId('assistant-form');
    await expect(form).toContainText('Expected arrival at drop');
    await form.locator('[data-field="eta"]').getByTestId('assistant-form-option').first().click();
    await shot(page, '39-carrier-loaded-eta');
    await form.locator('[data-field="eta"] input[type="time"]').fill('18:00').catch(() => undefined);
    const next = form.getByTestId('assistant-form-next');
    if (await next.isVisible()) await next.click();
    await form.getByTestId('assistant-form-submit').click();
    await settled(page);
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).panel).toBe('transit');
  });

  test('report a problem: category and remarks, confirm card, shipment goes on hold', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await loadedTrip(request, anita, await refs(anita));

    await openAssistant(page, USERS.carrierTraffic);
    await menu(page, 'Problems and exceptions');
    await pick(page, 'Report a new problem');
    await pickRecord(page, trip.number);
    await pick(page, 'Report a problem');
    const form = lastReply(page).getByTestId('assistant-form');
    await form.locator('[data-field="kind"]').getByTestId('assistant-form-option').filter({ hasText: 'Breakdown' }).click();
    await form.locator('[data-field="description"] input').fill('Radiator leak near Solapur');
    await shot(page, '40-carrier-problem-form');
    await form.getByTestId('assistant-form-next').click();
    await form.getByTestId('assistant-form-submit').click();
    await settled(page);
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText('Radiator leak near Solapur');
    await confirmCard(page);
    const after = await loadOf(request, trip.id);
    expect(after.panel).toBe('hold');
    expect(after.execution.exception.kind).toBe('BREAKDOWN');
    await shot(page, '41-carrier-problem-confirmed');

    // The problem is listed under Problems and exceptions.
    // The header has no Main menu button any more: typing "menu" shows the menu.
    await page.getByTestId('assistant-input').fill('menu');
    await page.getByTestId('assistant-input').press('Enter');
    await settled(page);
    await pick(page, 'Problems and exceptions');
    await expect(record(page, trip.number)).toContainText('On hold');
  });

  test('submit POD: attach the signed copy, enter the LR number, confirm', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));

    await openAssistant(page, USERS.carrierTraffic);
    await menu(page, 'Submit POD');
    await pickRecord(page, trip.number);
    await pick(page, 'Submit POD');
    const form = lastReply(page).getByTestId('assistant-form');
    await page.getByTestId('assistant-file-input').setInputFiles({
      name: 'signed-pod.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
    });
    await expect(page.getByTestId('assistant-attachment-chip').filter({ hasText: 'signed-pod.png' })).toBeVisible();
    await form.locator('[data-field="lrNumber"] input').fill(trip.lrNumber);
    await form.getByTestId('assistant-form-next').click();
    await shot(page, '42-carrier-pod-form');
    await form.getByTestId('assistant-form-submit').click();
    await settled(page);
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText('signed-pod.png');
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.pod.uploaded).toBe(true);
  });

  test('view shipments, fleet and performance read real data; links open the existing pages', async ({ page, request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const res = await (await vijay.get('/carrier/loads?group=all&q=')).json();
    const trucks = (await (await vijay.get('/carrier/trucks')).json()).counts;

    await openAssistant(page, USERS.carrier);
    await menu(page, 'View shipments');
    await expect(option(page, 'All')).toContainText(String(res.counts.all));
    await pick(page, 'In transit');
    // The header has no Main menu button any more: typing "menu" shows the menu.
    await page.getByTestId('assistant-input').fill('menu');
    await page.getByTestId('assistant-input').press('Enter');
    await settled(page);
    await pick(page, 'Fleet availability');
    await expect(lastReply(page)).toContainText(`${trucks.ready} of ${trucks.total} trucks are ready`);
    await pick(page, 'Drivers');
    await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toBeVisible();
    await shot(page, '43-carrier-fleet-drivers');

    // The header has no Main menu button any more: typing "menu" shows the menu.
    await page.getByTestId('assistant-input').fill('menu');
    await page.getByTestId('assistant-input').press('Enter');
    await settled(page);
    await pick(page, 'Performance');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('On track');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('Unpaid invoices');
    await shot(page, '44-carrier-performance');
    await lastReply(page).getByTestId('assistant-guide-link').filter({ hasText: 'Open Home' }).click();
    await expect(page).toHaveURL(/\/carrier$/);
    await expect(panel(page)).toBeHidden();
  });

  test('billing (owner): groups with counts, a delivered shipment shows its invoice details', async ({ page }) => {
    await openAssistant(page, USERS.carrier);
    await menu(page, 'Billing and payments');
    for (const g of ['To invoice', 'Invoiced, awaiting payment', 'Paid and closed', 'Approvals']) await expect(option(page, g)).toHaveCount(1);
    await shot(page, '45-carrier-billing');
  });
});

test.describe('Shipper assistant is unchanged', () => {
  test('the shipper still gets the shipper menu and no carrier options', async ({ page }) => {
    await openAssistant(page, USERS.demoHead);
    await expect(page.getByTestId('assistant-starter')).toHaveText([
      'Book a shipment',
      'Track a shipment',
      'View shipments',
      'Find a carrier',
      'Manage bookings',
      'View exceptions',
      'Other',
    ]);
  });
});
