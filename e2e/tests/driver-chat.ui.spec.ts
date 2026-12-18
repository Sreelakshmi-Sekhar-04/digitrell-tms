import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { driverPhone } from './driver-chat.helpers';
import { assignedTrip, loadedTrip, readyTrip } from './lr.helpers';
import { refs, shipperHead } from './trips.helpers';

const toast = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text });
const card = (page: Page) => page.getByRole('region', { name: 'Driver chat link' });

/** The WhatsApp tab goes to a real site: answer it here, so the test reads only the address. */
async function stubWhatsApp(page: Page) {
  await page.context().route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>wa</p>' }));
}

/** The link inside the message of a wa.me address. */
const linkIn = (waUrl: string) => /https?:\/\/\S+\/d\/[a-f0-9]{64}/.exec(decodeURIComponent(new URL(waUrl).searchParams.get('text') ?? ''))?.[0];

test.describe('Driver chat: the carrier sends the link from the load page', () => {
  test('Send link opens WhatsApp with the message, Copy reuses the same link, Cancel ends it', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await readyTrip(request, anita, await refs(anita));
    await stubWhatsApp(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
    await expect(card(page).getByText('No active link')).toBeVisible({ timeout: 60_000 });

    const [popup] = await Promise.all([page.waitForEvent('popup'), card(page).getByRole('button', { name: 'Send link to driver' }).click()]);
    await expect.poll(() => popup.url()).toMatch(/^https:\/\/wa\.me\/91\d{10}\?text=/);
    const message = decodeURIComponent(new URL(popup.url()).searchParams.get('text') ?? '');
    expect(message).toContain(trip.number);
    expect(message).toContain('/d/');
    expect(message).toContain('Open this link to update your trip:');
    const sent = linkIn(popup.url());
    expect(sent).toBeTruthy();
    await popup.close();
    await expect(card(page).getByText('Not opened yet')).toBeVisible();

    // Send, then Copy in the same visit: the same link, so Copy does not end the one just sent.
    await card(page).getByRole('button', { name: 'Copy link' }).click();
    await expect(toast(page, 'Link copied.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(sent);

    // A reload forgets the link (only its hash is stored): the buttons make a new one and say so.
    await page.reload();
    await expect(card(page).getByText('Sending a new link ends the earlier one.')).toBeVisible({ timeout: 60_000 });
    await expect(card(page).getByRole('button', { name: 'Send a new link' })).toBeVisible();

    await card(page).getByRole('button', { name: 'Cancel link' }).click();
    await expect(card(page).getByText('No active link')).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Send link to driver' })).toBeVisible();
  });

  test('Copy then Send gives the same link, and the card shows when the driver opened it', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await readyTrip(request, anita, await refs(anita));
    await stubWhatsApp(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
    await card(page).getByRole('button', { name: 'Copy link' }).click({ timeout: 60_000 });
    await expect(toast(page, 'Link copied.')).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const [popup] = await Promise.all([page.waitForEvent('popup'), card(page).getByRole('button', { name: 'Send link to driver' }).click()]);
    await expect.poll(() => popup.url()).toContain('wa.me');
    expect(linkIn(popup.url())).toBe(copied);
    await popup.close();

    // The driver opens it; after a reload the card says when.
    const phone = driverPhone(request, copied.split('/d/')[1]);
    expect((await phone.get()).status()).toBe(200);
    await page.reload();
    await expect(card(page).getByText(/Opened /)).toBeVisible({ timeout: 60_000 });
  });

  test('the accounts role sees the state but no buttons; the card is absent before the LR', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const vijay = await asUser(request, USERS.carrier);
    const trip = await readyTrip(request, anita, await refs(anita));
    expect((await vijay.post(`/carrier/loads/${trip.id}/driver-link`, {})).status()).toBe(201);
    await loginUi(page, USERS.carrierAccounts, `/carrier/shipments/${trip.id}`);
    await expect(card(page).getByText('Not opened yet')).toBeVisible({ timeout: 60_000 });
    await expect(card(page).getByRole('button')).toHaveCount(0);

    const early = await assignedTrip(request, anita, await refs(anita));
    await page.goto(`/carrier/shipments/${early.id}`);
    await expect(page.getByRole('heading', { name: /Truck confirmed|LR/ }).first()).toBeVisible({ timeout: 60_000 });
    await expect(card(page)).toHaveCount(0);
  });

  test('a creation failure closes the tab and shows the error', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await readyTrip(request, anita, await refs(anita));
    await stubWhatsApp(page);
    await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
    await expect(card(page).getByRole('button', { name: 'Send link to driver' })).toBeVisible({ timeout: 60_000 });
    await page.route('**/driver-link', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'WRONG_STATE', message: 'A driver link cannot be sent now.' } }) }) : r.continue()));
    const [popup] = await Promise.all([page.waitForEvent('popup'), card(page).getByRole('button', { name: 'Send link to driver' }).click()]);
    await expect.poll(() => popup.isClosed()).toBe(true);
    await expect(card(page).getByText('A driver link cannot be sent now.')).toBeVisible();
  });
});

test.describe('Driver chat: a driver problem reaches the carrier bell', () => {
  test('the bell shows the breakdown and opening it goes to the shipment', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const vijay = await asUser(request, USERS.carrier);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const link = await vijay.post(`/carrier/loads/${trip.id}/driver-link`, {});
    const phone = driverPhone(request, ((await link.json()).path as string).replace('/d/', ''));
    expect((await phone.post('/problems', { kind: 'BREAKDOWN', description: 'Axle broken' })).status()).toBe(200);

    await loginUi(page, USERS.carrier, '/carrier');
    await page.getByTestId('notif-bell').click();
    const item = page.getByRole('menuitem', { name: new RegExp(`Breakdown reported on ${trip.number}`) });
    await expect(item).toBeVisible({ timeout: 60_000 });
    await item.click();
    await expect(page).toHaveURL(new RegExp(`/carrier/shipments/${trip.id}$`));
  });
});
