import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { lastReply, settled, tapChoice, quietNotices } from './assistant.chat.helpers';
import { loadedTrip, readyTrip } from './lr.helpers';
import { bookPune, refs, shipperHead } from './trips.helpers';

/** The shipper gives the delivery time at booking; the carrier sees it and only reports a late arrival, with a reason. */
const SHOTS = 'test-results/shots';
const loadOf = async (request: APIRequestContext, id: string) =>
  (await (await (await asUser(request, USERS.carrier)).get(`/carrier/loads/${id}`)).json()).load;
const shown = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
/** "YYYY-MM-DDTHH:mm" India time, `hours` after `iso`. */
const after = (iso: string, hours: number) => new Date(Date.parse(iso) + (hours + 5.5) * 3600_000).toISOString().slice(0, 16);
const say = async (page: Page, text: string) => {
  await settled(page);
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-input').press('Enter');
  await settled(page);
};

test.describe('Carrier: the delivery time is the shipper’s', () => {
  test('the offer shows it before accepting', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita));
    await loginUi(page, USERS.carrier, `/carrier/shipments/${trip.id}`);
    const by = page.getByTestId('offer-deliver-by');
    await expect(by).toBeVisible({ timeout: 60_000 });
    const load = await loadOf(request, trip.id);
    await expect(by).toContainText(shown(load.expectedDeliveryAt));
    await page.screenshot({ path: `${SHOTS}/delivery-offer-1440.png`, fullPage: true });
  });

  test('Loaded asks no time; a late arrival needs a reason and is shown apart from the delivery time', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await readyTrip(request, anita, await refs(anita));
    await (await asUser(request, USERS.carrierTraffic)).post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP' });
    const before = (await loadOf(request, trip.id)).expectedDeliveryAt as string;
    await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
    await page.getByRole('button', { name: 'Loaded: start trip' }).click({ timeout: 60_000 });
    await expect(page.getByRole('heading', { name: 'On the road' })).toBeVisible();
    await expect(page.getByTestId('road-deliver-by')).toContainText(shown(before));

    await page.getByLabel(/^Where is the truck/).fill('Solapur bypass');
    await page.getByLabel(/^New ETA at drop/).fill(after(before, 26));
    await page.getByLabel(/^Reason for delay/).selectOption('TRAFFIC');
    await page.getByRole('button', { name: 'Update location' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Location updated.' })).toBeVisible();
    const now = await loadOf(request, trip.id);
    expect(now.expectedDeliveryAt).toBe(before); // the report never changes the shipper's time
    await expect(page.getByTestId('road-deliver-by')).toContainText(shown(before));
    await expect(page.getByTestId('road-arrival')).toContainText(shown(now.execution.eta));
    await page.screenshot({ path: `${SHOTS}/delivery-late-road-1440.png`, fullPage: true });
  });

  test('chat: the reason Other needs a note before the card', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const before = (await loadOf(request, trip.id)).expectedDeliveryAt as string;
    await quietNotices(page);
    await loginUi(page, USERS.carrierTraffic);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('assistant-open').click();
    await say(page, trip.number);
    await tapChoice(page, 'Update location');
    await tapChoice(page, /Pune|Chennai|Hosur/);
    const late = after(before, 26);
    await say(page, `${late.slice(8, 10)}/${late.slice(5, 7)}/${late.slice(0, 4)} ${late.slice(11)}`);
    await expect(lastReply(page)).toContainText('What is the reason for the delay?');
    await say(page, 'Other');
    await expect(lastReply(page)).toContainText(/short note/i);
    await expect(lastReply(page)).not.toContainText('reasonNote');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    await say(page, 'Waiting for a police escort');
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText('Waiting for a police escort');
    await card.getByTestId('assistant-action-confirm').click();
    await expect(card.getByTestId('assistant-action-result')).toBeVisible();
    expect(Date.parse((await loadOf(request, trip.id)).execution.eta)).toBeGreaterThan(Date.parse(before));
  });

  test('home: each exception names its real cause; on hold is "On hold"', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const held = await loadedTrip(request, anita, await refs(anita));
    const late = await loadedTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.post(`/carrier/loads/${held.id}/exceptions`, { kind: 'BREAKDOWN', description: 'Tyre burst' })).status()).toBeLessThan(300);
    const due = (await loadOf(request, late.id)).expectedDeliveryAt as string;
    const eta = new Date(Date.parse(due) + 26 * 3600_000).toISOString();
    expect((await divya.post(`/carrier/loads/${late.id}/events`, { type: 'LOCATION', location: 'Solapur', eta, reason: { category: 'TRAFFIC' } })).status()).toBe(200);
    await loginUi(page, USERS.carrier, '/carrier');
    // The card shows the five worst; the API carries the reasons for every row.
    const rows = (await (await (await asUser(request, USERS.carrier)).get('/carrier/home')).json()).activeTrips as { id: string; reasons: string[] }[];
    expect(rows.find((r) => r.id === held.id)!.reasons).toContain('on hold after a reported problem');
    expect(rows.find((r) => r.id === late.id)!.reasons).toContain('reported arrival is after the expected delivery time');
    const card = page.locator('section').filter({ hasText: 'Shipment exceptions' }).last();
    await expect(card).toBeVisible({ timeout: 60_000 });
    await expect(card).not.toContainText('promised');
    for (const [trip, chip, words] of [[held, 'On hold', 'On hold after a reported problem.'], [late, 'May run late', 'deliver by']] as const) {
      const row = card.locator('li').filter({ hasText: trip.number });
      if (await row.count()) {
        await expect(row).toContainText(chip);
        await expect(row).toContainText(words);
      }
    }
    await page.screenshot({ path: `${SHOTS}/delivery-home-causes-1440.png`, fullPage: true });
  });

  test('chat: a late arrival time asks for the reason, then records it', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const before = (await loadOf(request, trip.id)).expectedDeliveryAt as string;
    await quietNotices(page);
    await loginUi(page, USERS.carrierTraffic);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('assistant-open').click();
    await say(page, trip.number);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText('Deliver by');
    await tapChoice(page, 'Update location');
    await tapChoice(page, /Pune|Chennai|Hosur/);
    await expect(lastReply(page)).toContainText('arrival time');
    const late = after(before, 26);
    await say(page, `${late.slice(8, 10)}/${late.slice(5, 7)}/${late.slice(0, 4)} ${late.slice(11)}`);
    await expect(lastReply(page)).toContainText('What is the reason for the delay?');
    await expect(lastReply(page)).not.toContainText('reasonCategory');
    await page.screenshot({ path: `${SHOTS}/delivery-chat-reason-1440.png` });
    await tapChoice(page, 'Traffic');
    const card = lastReply(page).getByTestId('assistant-action-card');
    await expect(card).toContainText('Traffic');
    await card.getByTestId('assistant-action-confirm').click();
    await expect(card.getByTestId('assistant-action-result')).toBeVisible();
    const now = await loadOf(request, trip.id);
    expect(now.expectedDeliveryAt).toBe(before);
    expect(Date.parse(now.execution.eta)).toBeGreaterThan(Date.parse(before));
  });
});
