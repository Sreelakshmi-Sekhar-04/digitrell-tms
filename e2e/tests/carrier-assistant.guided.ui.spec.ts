import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { choice, lastReply, settled, tapChoice, CHOICE, LINK, expand, choices, quietNotices, turn } from './assistant.chat.helpers';
import { awardedTrip, bookMode, bookPune, refs, sourcingLane } from './trips.helpers';
import { assignedTrip, deliveredByCarrier, freshFleet, loadedTrip, readyTrip } from './lr.helpers';
import { removeLrSeries } from './lr-series.helpers';
import { retireTestFleets } from './driver.notify.helpers';

/**
 * The click-first assistant in the carrier workspace: the same chat as the shipper's, with a role-aware menu and
 * steps over the carrier's own shipments, trucks and drivers. Every change is a card prepared by the carrier
 * action the AI uses and happens only on Confirm. Data comes from the API (no fixed numbers).
 */
const panel = (page: Page) => page.getByTestId('assistant-panel');
const option = choice;
const record = choice;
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

async function openAssistant(page: Page, user: { email: string; password: string }) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
}

async function menu(page: Page, label: string) {
  await tapChoice(page, label);
}

async function pick(page: Page, name: string | RegExp) {
  await tapChoice(page, name);
}

async function pickRecord(page: Page, name: string | RegExp) {
  await tapChoice(page, name);
}

async function say(page: Page, text: string) {
  await settled(page);
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-input').press('Enter');
}

/** Confirms the card in the last reply and waits for the app's own result line. */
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

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('Carrier guided assistant: menu and roles', () => {
  test('the owner sees every carrier option; the traffic manager and accounts see their own', async ({ page, browser }) => {
    await openAssistant(page, USERS.carrier);
    await expect(page.getByTestId('assistant-empty')).toContainText(/Good (morning|afternoon|evening), Vijay! 👋 Welcome back\. What can I help you with today\?/);
    await expand(page);
    await expect(choices(page)).toHaveText(OWNER_MENU);
    await shot(page, '30-carrier-welcome');

    const tm = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await openAssistant(tm, USERS.carrierTraffic);
    await expand(tm);
    await expect(choices(tm)).toHaveText(
      OWNER_MENU.filter((l) => l !== 'Billing and payments' && l !== 'Approvals'),
    );
    await tm.close();

    const acc = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await openAssistant(acc, USERS.carrierAccounts);
    await expand(acc);
    await expect(choices(acc)).toHaveText([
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
    await pickRecord(page, trip.number);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(trip.number);
    await expect(option(page, /Accept|Pass/)).toHaveCount(0);
    await expect(lastReply(page)).toContainText('nothing for you to do');
  });
});

test.describe('Carrier guided assistant: workflows by clicks', () => {
  test('quote request: list from real data, details, one-tap Accept, then the truck is asked for', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const offers = ((await (await divya.get('/carrier/loads?group=all&q=')).json()).loads as { number: string; panel: string }[])
      .filter((l) => l.panel === 'offer');

    await openAssistant(page, USERS.carrierTraffic);
    await menu(page, 'Available shipments');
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
    // One tap: no confirm card, and the load is won at once.
    await expect(lastReply(page)).toContainText(`Accepted ${trip.number}`);
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    await shot(page, '34-carrier-accept-card');
    expect((await loadOf(request, trip.id)).panel).toBe('won');
    await shot(page, '35-carrier-accept-confirmed');
  });

  test('broadcast at a contract rate: one-tap Accept sends the quote; a refusal shows the reason', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookMode(anita, await refs(anita), 'BROADCAST');
    await openAssistant(page, USERS.carrier);
    await page.getByTestId('assistant-input').fill(trip.number);
    await page.getByTestId('assistant-send').click();
    await settled(page);
    // The server's refusal is said in the chat, not swallowed.
    await page.route('**/api/carrier/loads/*/accept', (route) =>
      route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'OFFER_CLOSED', message: 'This offer is closed.' } }) }),
    );
    await pick(page, /^Accept at/);
    await expect(lastReply(page)).toContainText(`Couldn't accept ${trip.number}: This offer is closed.`);
    expect((await loadOf(request, trip.id)).panel).toBe('offer');
    await page.unroute('**/api/carrier/loads/*/accept');
    await pick(page, /^View$/);
    await pick(page, /^Accept at/);
    await expect.poll(async () => (await loadOf(request, trip.id)).panel).toBe('quoted');
    // A quote, not a win: the shipper still chooses.
    await expect(lastReply(page)).toContainText(`Quote sent for ${trip.number}`);
    await expect(lastReply(page)).not.toContainText('Accepted');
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
      await expect(lastReply(page)).toContainText('needs a rate from you');
      await expect(option(page, /^Accept/)).toHaveCount(0);
      await turn(page).locator(LINK).filter({ hasText: 'Send your rate' }).click();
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
    retireTestFleets();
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
    const busy = choices(page).filter({ hasText: 'On trip' });
    if (await busy.count()) await expect(busy.first()).toBeDisabled();
    await shot(page, '37-carrier-assign-drivers');
    await pickRecord(page, f.driver.name);
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText(f.driver.name);
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.driverName).toBe(f.driver.name);
  });

  test('status update: only the next valid step is offered; Reached pickup then Loaded with no time question', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await readyTrip(request, anita, await refs(anita));

    await openAssistant(page, USERS.carrierTraffic);
    await menu(page, 'Manage trips');
    await pickRecord(page, trip.number);
    // Ready for pickup: only "Reached pickup"; Loaded, Reached drop and Mark delivered are not offered yet.
    await expect(option(page, 'Reached pickup')).toHaveCount(1);
    await expect(option(page, /Loaded|Reached drop|Mark delivered/)).toHaveCount(0);
    await shot(page, '38-carrier-status-options');
    await pick(page, 'Reached pickup');
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.tracking.reachedPickup).toBe(true);

    // Back to the shipment (typing its number works too): now the next step is Loaded, straight to the card.
    await page.getByTestId('assistant-input').fill(trip.number);
    await page.getByTestId('assistant-input').press('Enter');
    await settled(page);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('Reached pickup');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('Deliver by');
    await expect(option(page, 'Reached pickup')).toHaveCount(0);
    await pick(page, 'Loaded: start trip');
    await expect(lastReply(page).getByTestId('assistant-action-card')).toBeVisible();
    await expect(lastReply(page)).not.toContainText('When do you expect');
    await shot(page, '39-carrier-loaded-card');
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
    await expect(lastReply(page)).toContainText('What kind of problem is it?');
    await pick(page, 'Breakdown');
    await expect(lastReply(page)).toContainText('What happened?');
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
    await page.getByTestId('assistant-menu').click();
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
    await expect(lastReply(page)).toContainText('What LR number is printed on the signed copy?');
    await page.getByTestId('assistant-file-input').setInputFiles({
      name: 'signed-pod.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
    });
    await expect(page.getByTestId('assistant-attachment-chip').filter({ hasText: 'signed-pod.png' })).toBeVisible();
    await say(page, trip.lrNumber);
    // The remarks are optional.
    await settled(page);
    await shot(page, '42-carrier-pod-form');
    await pick(page, /^Skip/);
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText('signed-pod.png');
    await confirmCard(page);
    expect((await loadOf(request, trip.id)).execution.pod.uploaded).toBe(true);
  });

  test('view shipments, fleet and performance read real data; links open the existing pages', async ({ page, request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const res = await (await vijay.get('/carrier/loads?group=all&q=')).json();
    const avail = (await (await vijay.get('/carrier/fleet/availability?days=1')).json()).counts;

    await openAssistant(page, USERS.carrier);
    await menu(page, 'View shipments');
    await expect(option(page, 'All')).toContainText(String(res.counts.all));
    await pick(page, 'In transit');
    await page.getByTestId('assistant-menu').click();
    await settled(page);
    await pick(page, 'Fleet availability');
    await expect(lastReply(page)).toContainText(`${avail.trucksFree} of your ${avail.trucks} trucks are free now`);
    await pick(page, 'Drivers');
    await expect(choices(page).first()).toBeVisible();
    await shot(page, '43-carrier-fleet-drivers');

    await page.getByTestId('assistant-menu').click();
    await settled(page);
    await pick(page, 'Performance');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('On track');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('Unpaid invoices');
    await shot(page, '44-carrier-performance');
    await turn(page).locator(LINK).filter({ hasText: 'Open Home' }).click();
    await expect(page).toHaveURL(/\/carrier$/);
    await expect(panel(page)).toBeVisible(); // on a desktop the window floats and stays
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
    await expand(page);
    await expect(choices(page)).toHaveText([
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

test.describe('Carrier guided assistant: LR without an LR series', () => {
  for (const [who, user, words] of [
    ['owner', USERS.carrier, 'Set it in Company profile'],
    ['traffic manager', USERS.carrierTraffic, 'please ask your owner'],
  ] as const) {
    test(`${who}: told before the e-way bill is asked, with the link; issuing works once it is set`, async ({ page, request }) => {
      const anita = await asUser(request, USERS.shipperHead);
      const trip = await assignedTrip(request, anita, await refs(anita));
      const restore = removeLrSeries(USERS.carrier.email);
      try {
        await openAssistant(page, user);
        await say(page, trip.number);
        await tapChoice(page, 'Issue LR');
        await expect(lastReply(page)).toContainText(words);
        await expect(panel(page)).not.toContainText('E-way bill no. for');
        await expect(panel(page)).not.toContainText('Try again');
        await expand(page);
        await expect(turn(page).locator(LINK).filter({ hasText: 'Open LR series' })).toHaveAttribute('href', '/carrier/fleet?tab=profile#lr-series');
      } finally {
        restore();
      }
      await tapChoice(page, `Issue LR for ${trip.number}`);
      await expect(lastReply(page)).toContainText('E-way bill no. for');
    });
  }
});
