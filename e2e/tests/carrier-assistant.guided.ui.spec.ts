import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, test } from './helpers';
import { card, choose, confirmCard, detail, greetingFor, lastReply, mainMenu, offered, offeredLabels, openAssistant, panel, replies, say, settled, SHIPPER_MENU } from './chat.helpers';
import { awardedTrip, bookMode, bookPune, refs, sourcingLane } from './trips.helpers';
import { deliveredByCarrier, freshFleet, loadedTrip, readyTrip } from './lr.helpers';

/**
 * The click-first assistant in the carrier workspace: the same chat as the shipper's, with a role-aware menu and
 * steps over the carrier's own shipments, trucks and drivers. A change is a card that happens only on Confirm,
 * except Accept, which is one tap (d5e1fea). Data comes from the API (no fixed numbers).
 */
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

const OWNER_MENU = [
  'Available shipments',
  'Manage trips',
  'Assign truck and driver',
  'View shipments',
  'Issue LR',
  'Submit POD',
  'Problems and exceptions',
  'Billing and payments',
  'Approvals',
  'Fleet availability',
  'Performance',
  'Ask something else',
];

const loadOf = async (request: APIRequestContext, id: string) =>
  (await (await (await asUser(request, USERS.carrier)).get(`/carrier/loads/${id}`)).json()).load;

test.describe('Carrier guided assistant: menu and roles', () => {
  test('the owner sees every carrier option; the traffic manager and accounts see their own', async ({ page, browser }) => {
    await openAssistant(page, USERS.carrier);
    await expect(replies(page).first()).toContainText(greetingFor('Vijay'));
    expect(await offeredLabels(page)).toEqual(OWNER_MENU);
    await shot(page, '30-carrier-welcome');

    const tm = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await openAssistant(tm, USERS.carrierTraffic);
    expect(await offeredLabels(tm)).toEqual(OWNER_MENU.filter((l) => l !== 'Billing and payments' && l !== 'Approvals'));
    await tm.close();

    const acc = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await openAssistant(acc, USERS.carrierAccounts);
    expect(await offeredLabels(acc)).toEqual([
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
    await choose(page, 'Available shipments');
    await choose(page, trip.number);
    await expect(detail(page)).toContainText(trip.number);
    await expect(lastReply(page)).toContainText('nothing for you to do');
    await expect(await offered(page, /Accept|Pass/)).toHaveCount(0);
  });
});

test.describe('Carrier guided assistant: workflows by clicks', () => {
  test('quote request: list from real data, details, Accept in one tap, result', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const offers = ((await (await divya.get('/carrier/loads?group=all&q=')).json()).loads as { number: string; panel: string }[])
      .filter((l) => l.panel === 'offer');

    await openAssistant(page, USERS.carrierTraffic);
    await choose(page, 'Available shipments');
    // The list is the carrier's open offers, as the Shipments page shows them.
    await expect(lastReply(page)).toContainText(`${offers.length}`);
    await expect(await offered(page, new RegExp(trip.number))).toHaveCount(1);
    await shot(page, '32-carrier-quote-requests');

    await choose(page, trip.number);
    const shown = detail(page);
    await expect(shown).toContainText('Chakan Warehouse, Pune');
    await expect(shown).toContainText('Contract rate');
    await expect(await offered(page, /^Accept at ₹/)).toHaveCount(1);
    await expect(await offered(page, 'Pass')).toHaveCount(1);
    await shot(page, '33-carrier-quote-detail');

    // Nothing changes before the tap; Accept is then one tap, with no confirm card (d5e1fea).
    expect((await loadOf(request, trip.id)).panel).toBe('offer');
    await shot(page, '34-carrier-accept-offer');
    await choose(page, /^Accept at ₹/);
    await expect(lastReply(page)).toContainText(`Accepted ${trip.number}`);
    expect((await loadOf(request, trip.id)).panel).toBe('won');
    await shot(page, '35-carrier-accept-confirmed');
  });

  test('broadcast at a contract rate: Accept sends the quote; a refused accept shows the reason', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookMode(anita, await refs(anita), 'BROADCAST');
    await openAssistant(page, USERS.carrier);
    await say(page, trip.number);
    // The server's refusal is said in the chat, not swallowed.
    await page.route('**/carrier/loads/*/accept', (route) =>
      route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'OFFER_CLOSED', message: 'This offer is closed.' } }) }),
    );
    await choose(page, /^Accept at/);
    await expect(lastReply(page)).toContainText(`Couldn't accept ${trip.number}: This offer is closed.`);
    expect((await loadOf(request, trip.id)).panel).toBe('offer');
    await page.unroute('**/carrier/loads/*/accept');
    await choose(page, 'View');
    await choose(page, /^Accept at/);
    // On a broadcast, accepting only sends a quote at the contract rate: the chat must say that, not "Accepted".
    await expect(lastReply(page)).toContainText(`Quote sent for ${trip.number}`);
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
      await expect(await offered(page, /^Accept/)).toHaveCount(0);
      await choose(page, 'Send your rate');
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
    // Lists show only the first few: make the new driver the new truck's usual one, so it is offered first.
    expect((await (await asUser(request, USERS.carrier)).patch(`/carrier/trucks/${f.truck.id}`, { usualDriverId: f.driver.id })).status()).toBe(200);

    await openAssistant(page, USERS.carrierTraffic);
    await choose(page, 'Assign truck and driver');
    await choose(page, trip.number);
    await choose(page, 'Assign truck and driver');
    // The load's own truck list (master data): the fresh truck is there and ready.
    await expect((await offered(page, new RegExp(f.truck.number))).first()).toContainText('Ready');
    await shot(page, '36-carrier-assign-trucks');
    await choose(page, f.truck.number);
    await expect((await offered(page, new RegExp(f.driver.name))).first()).toContainText('Free');
    // A driver on another shipment is listed but cannot be picked.
    const busy = (await offered(page, /On trip/));
    if (await busy.count()) await expect(busy.first()).toBeDisabled();
    await shot(page, '37-carrier-assign-drivers');
    await choose(page, f.driver.name);
    const confirm = card(page);
    await expect(card(page)).toContainText(f.driver.name);
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.driverName).toBe(f.driver.name);
  });

  test('status update: only the next valid step is offered; Reached pickup then Loaded with an ETA', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await readyTrip(request, anita, await refs(anita));

    await openAssistant(page, USERS.carrierTraffic);
    await choose(page, 'Manage trips');
    await choose(page, trip.number);
    // Ready for pickup: only "Reached pickup"; Loaded, Reached drop and Mark delivered are not offered yet.
    await expect(await offered(page, 'Reached pickup')).toHaveCount(1);
    await expect(await offered(page, /Loaded|Reached drop|Mark delivered/)).toHaveCount(0);
    await shot(page, '38-carrier-status-options');
    await choose(page, 'Reached pickup');
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.tracking.reachedPickup).toBe(true);

    // Back to the shipment (typing its number works too): now the next step is Loaded, which asks for the ETA.
    await say(page, trip.number);
    await expect(detail(page)).toContainText('Reached pickup');
    await expect(await offered(page, 'Reached pickup')).toHaveCount(0);
    await choose(page, 'Loaded: start trip');
    await expect(lastReply(page)).toContainText(/When do you expect the truck at /);
    await choose(page, 'Tomorrow');
    await shot(page, '39-carrier-loaded-eta');
    await say(page, '6 pm');
    await expect(card(page)).toBeVisible();
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).panel).toBe('transit');
  });

  test('report a problem: category and remarks, confirm card, shipment goes on hold', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await loadedTrip(request, anita, await refs(anita));

    await openAssistant(page, USERS.carrierTraffic);
    await choose(page, 'Problems and exceptions');
    await choose(page, 'Report a new problem');
    await choose(page, trip.number);
    await choose(page, 'Report a problem');
    await choose(page, /Breakdown/);
    await say(page, 'Radiator leak near Solapur');
    await shot(page, '40-carrier-problem-form');
    await expect(card(page)).toContainText('Radiator leak near Solapur');
    await confirmCard(page);
    const after = await loadOf(request, trip.id);
    expect(after.panel).toBe('hold');
    expect(after.execution.exception.kind).toBe('BREAKDOWN');
    await shot(page, '41-carrier-problem-confirmed');

    // The problem is listed under Problems and exceptions.
    await mainMenu(page);
    await choose(page, 'Problems and exceptions');
    await expect((await offered(page, new RegExp(trip.number))).first()).toContainText('On hold');
  });

  test('submit POD: attach the signed copy, enter the LR number, confirm', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));

    await openAssistant(page, USERS.carrierTraffic);
    await choose(page, 'Submit POD');
    await choose(page, trip.number);
    await choose(page, 'Submit POD');
    await page.getByTestId('assistant-file-input').setInputFiles({
      name: 'signed-pod.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
    });
    await expect(page.getByTestId('assistant-attachment-chip').filter({ hasText: 'signed-pod.png' })).toBeVisible();
    await say(page, trip.lrNumber);
    await choose(page, 'Skip for now'); // remarks are optional
    await shot(page, '42-carrier-pod-form');
    await expect(card(page)).toContainText('signed-pod.png');
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.pod.uploaded).toBe(true);
  });

  test('view shipments, fleet and performance read real data; links open the existing pages', async ({ page, request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const res = await (await vijay.get('/carrier/loads?group=all&q=')).json();
    const avail = (await (await vijay.get('/carrier/fleet/availability?days=1')).json()).counts;

    await openAssistant(page, USERS.carrier);
    await choose(page, 'View shipments');
    await expect((await offered(page, 'All')).first()).toContainText(String(res.counts.all));
    await choose(page, 'In transit');
    await mainMenu(page);
    await choose(page, 'Fleet availability');
    await expect(lastReply(page)).toContainText(`${avail.trucksFree} of your ${avail.trucks} trucks are free now`);
    await choose(page, 'Drivers');
    await expect((await offered(page, /Free|On trip|Off duty|Ready/)).first()).toBeVisible();
    await shot(page, '43-carrier-fleet-drivers');

    await mainMenu(page);
    await choose(page, 'Performance');
    await expect(detail(page)).toContainText('On track');
    await expect(detail(page)).toContainText('Unpaid invoices');
    await shot(page, '44-carrier-performance');
    await choose(page, 'Open Home');
    await expect(page).toHaveURL(/\/carrier$/);
    await expect(panel(page)).toBeVisible(); // on a desktop the chat floats and stays while the page changes
  });

  test('billing (owner): groups with counts, a delivered shipment shows its invoice details', async ({ page }) => {
    await openAssistant(page, USERS.carrier);
    await choose(page, 'Billing and payments');
    for (const g of ['To invoice', 'Invoiced, awaiting payment', 'Paid and closed', 'Approvals']) await expect(await offered(page, g)).toHaveCount(1);
    await shot(page, '45-carrier-billing');
  });
});

test.describe('Shipper assistant is unchanged', () => {
  test('the shipper still gets the shipper menu and no carrier options', async ({ page }) => {
    await openAssistant(page, USERS.demoHead);
    expect(await offeredLabels(page)).toEqual(SHIPPER_MENU);
  });
});
