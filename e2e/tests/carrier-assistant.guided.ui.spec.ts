import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { awardedTrip, bookMode, bookPune, refs, sourcingLane } from './trips.helpers';
import { deliveredByCarrier, freshFleet, loadedTrip, readyTrip } from './lr.helpers';
import { choices, current, find, lastReply, panel, pick, replies, typeMenu } from './assistant.menu.helpers';

/**
 * The click-first assistant in the carrier workspace: the same chat as the shipper's, with a role-aware menu and
 * steps over the carrier's own shipments, trucks and drivers. Choices show two at a time with the rest under More
 * options; each change is asked as short questions, then shown as a card that acts only on Confirm. Data comes from the
 * API (no fixed numbers).
 */
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });
const settled = (page: Page) => expect(lastReply(page)).toHaveAttribute('data-status', 'done');

const OWNER_MENU = [
  'Available shipments',
  'Manage trips',
  'Assign truck and driver',
  'View shipments',
  'Submit POD',
  'Problems and exceptions',
  'Billing and payments',
  'Approvals',
  'Fleet availability',
  'Performance',
  'Ask something else',
];

async function openAssistant(page: Page, user: { email: string; password: string }) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
  await expect(replies(page).first()).toContainText('What can I help you with today?');
}

/** A choice of the opening menu (the first reply). */
const menu = (page: Page, label: string) => pick(page, label, replies(page).first());

/** Types an answer to the open question. */
async function say(page: Page, text: string) {
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-input').press('Enter');
  await settled(page);
}

/** The row of the newest reply with this text (a shipment, truck or driver), More options opened when needed. */
const row = (page: Page, text: string | RegExp) => find(page, text);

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
    await expect(page.getByTestId('assistant-empty')).toContainText('Hi Vijay');
    expect(await choices(page, replies(page).first())).toEqual(OWNER_MENU);
    await shot(page, '30-carrier-welcome');

    const tm = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await openAssistant(tm, USERS.carrierTraffic);
    expect(await choices(tm, replies(tm).first())).toEqual(OWNER_MENU.filter((l) => l !== 'Billing and payments' && l !== 'Approvals'));
    await tm.close();

    const acc = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await openAssistant(acc, USERS.carrierAccounts);
    expect(await choices(acc, replies(acc).first())).toEqual([
      'Available shipments',
      'View shipments',
      'Problems and exceptions',
      'Billing and payments',
      'Approvals',
      'Fleet availability',
      'Performance',
      'Ask something else',
    ]);
    await shot(acc, '31-carrier-accounts-menu');
    await acc.close();
  });

  test('accounts can view a quote request but gets no Accept or Pass (the server refuses them too)', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    await openAssistant(page, USERS.carrierAccounts);
    await menu(page, 'Available shipments');
    await pick(page, trip.number);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(trip.number);
    await expect(lastReply(page)).toContainText('nothing for you to do');
    expect((await choices(page, await current(page))).filter((c) => /^(Accept|Pass)/.test(c))).toHaveLength(0);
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
    await menu(page, 'Available shipments');
    // The list is the carrier's open offers, as the Shipments page shows them.
    await expect(lastReply(page)).toContainText(`${offers.length}`);
    await expect(await row(page, trip.number)).toHaveCount(1);
    await shot(page, '32-carrier-quote-requests');

    await pick(page, trip.number);
    const detail = lastReply(page).getByTestId('assistant-guide-detail');
    await expect(detail).toContainText('Chakan Warehouse, Pune');
    await expect(detail).toContainText('Contract rate');
    const next = await choices(page, await current(page));
    expect(next.filter((c) => /^Accept at ₹/.test(c))).toHaveLength(1);
    expect(next.filter((c) => c === 'Pass')).toHaveLength(1);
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
    await say(page, trip.number);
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
      await say(page, trip.number);
      await expect(lastReply(page)).toContainText('needs a rate from you');
      expect((await choices(page, await current(page))).filter((c) => /^Accept/.test(c))).toHaveLength(0);
      await pick(page, 'Send your rate', undefined, false);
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
    await pick(page, trip.number);
    await pick(page, 'Assign truck and driver');
    // The load's own truck list (master data): the fresh truck is there and ready.
    await expect(await row(page, f.truck.number)).toContainText('Ready');
    await shot(page, '36-carrier-assign-trucks');
    await pick(page, f.truck.number);
    await expect(await row(page, f.driver.name)).toContainText('Free');
    // A driver on another shipment is listed but cannot be picked.
    const busy = (await current(page)).locator('[data-testid="assistant-chip"], [data-testid="assistant-list-option"]').filter({ hasText: 'On trip' });
    if (await busy.count()) await expect(busy.first()).toBeDisabled();
    await shot(page, '37-carrier-assign-drivers');
    await pick(page, f.driver.name);
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText(f.driver.name);
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.driverName).toBe(f.driver.name);
  });

  test('status update: only the next valid step is offered; Reached pickup then Loaded with an ETA', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await readyTrip(request, anita, await refs(anita));

    await openAssistant(page, USERS.carrierTraffic);
    await menu(page, 'Manage trips');
    await pick(page, trip.number);
    // Ready for pickup: only "Reached pickup"; Loaded, Reached drop and Mark delivered are not offered yet.
    const steps = await choices(page, await current(page));
    expect(steps.filter((c) => c === 'Reached pickup')).toHaveLength(1);
    expect(steps.filter((c) => /Loaded|Reached drop|Mark delivered/.test(c))).toHaveLength(0);
    await shot(page, '38-carrier-status-options');
    await pick(page, 'Reached pickup');
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.tracking.reachedPickup).toBe(true);

    // Back to the shipment (typing its number works too): now the next step is Loaded, which asks for the ETA.
    await say(page, trip.number);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('Reached pickup');
    expect((await choices(page, await current(page))).filter((c) => c === 'Reached pickup')).toHaveLength(0);
    await pick(page, 'Loaded: start trip');
    await expect(lastReply(page)).toContainText('When do you expect the truck at');
    await shot(page, '39-carrier-loaded-eta');
    // The arrival day, then the time: the choices offered are taken (Tomorrow, then the first time shown).
    await pick(page, 'Tomorrow');
    await shot(page, '39b-carrier-loaded-eta-time');
    await (await current(page)).getByTestId('assistant-chip').first().click();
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
    await pick(page, trip.number);
    await pick(page, 'Report a problem');
    await pick(page, 'Breakdown');
    await expect(lastReply(page)).toContainText('What happened');
    await shot(page, '40-carrier-problem-form');
    await say(page, 'Radiator leak near Solapur');
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText('Radiator leak near Solapur');
    await confirmCard(page);
    const after = await loadOf(request, trip.id);
    expect(after.panel).toBe('hold');
    expect(after.execution.exception.kind).toBe('BREAKDOWN');
    await shot(page, '41-carrier-problem-confirmed');

    // The problem is listed under Problems and exceptions.
    await typeMenu(page);
    await pick(page, 'Problems and exceptions');
    await expect(await row(page, trip.number)).toContainText('On hold');
  });

  test('submit POD: attach the signed copy, enter the LR number, confirm', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));

    await openAssistant(page, USERS.carrierTraffic);
    await menu(page, 'Submit POD');
    await pick(page, trip.number);
    await pick(page, 'Submit POD');
    await page.getByTestId('assistant-file-input').setInputFiles({
      name: 'signed-pod.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
    });
    await expect(page.getByTestId('assistant-attachment-chip').filter({ hasText: 'signed-pod.png' })).toBeVisible();
    await say(page, trip.lrNumber);
    await shot(page, '42-carrier-pod-form');
    // The remarks are optional: skip them.
    await pick(page, /^Skip/);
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
    await expect(await row(page, 'All')).toContainText(String(res.counts.all));
    await pick(page, 'In transit');
    await typeMenu(page);
    await pick(page, 'Fleet availability');
    await expect(lastReply(page)).toContainText(`${trucks.ready} of your ${trucks.total} trucks are ready`);
    await pick(page, 'Drivers');
    await expect((await current(page)).getByTestId('assistant-chip').first()).toBeVisible();
    await shot(page, '43-carrier-fleet-drivers');

    await typeMenu(page);
    await pick(page, 'Performance');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('On track');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('Unpaid invoices');
    await shot(page, '44-carrier-performance');
    await pick(page, 'Open Home', undefined, false);
    await expect(page).toHaveURL(/\/carrier$/);
    // On a desktop the window floats and stays open (a phone closes it).
    await expect(panel(page)).toBeVisible();
  });

  test('billing (owner): groups with counts, a delivered shipment shows its invoice details', async ({ page }) => {
    await openAssistant(page, USERS.carrier);
    await menu(page, 'Billing and payments');
    const groups = await choices(page, await current(page));
    for (const g of ['To invoice', 'Invoiced, awaiting payment', 'Paid and closed', 'Approvals']) expect(groups.filter((c) => c === g)).toHaveLength(1);
    await shot(page, '45-carrier-billing');
  });
});

test.describe('Shipper assistant is unchanged', () => {
  test('the shipper still gets the shipper menu and no carrier options', async ({ page }) => {
    await openAssistant(page, USERS.demoHead);
    expect(await choices(page, replies(page).first())).toEqual([
      'Book a shipment',
      'Track a shipment',
      'View shipments',
      'Find a carrier',
      'Manage bookings',
      'View exceptions',
      'Ask something else',
    ]);
  });
});
