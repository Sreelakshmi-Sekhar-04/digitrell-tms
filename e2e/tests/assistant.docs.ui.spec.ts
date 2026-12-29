import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { refs, shipperHead } from './trips.helpers';
import { assignedTrip, recordEwayBill } from './lr.helpers';
import { PNG, documentedTrip, driverLogin, driverTrip, upload, PASSWORD } from './assistant.docs.helpers';

/** Documents in the chat: View opens a new tab, Download saves a named file; own documents only. */
const say = async (page: Page, text: string) => {
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-send').click();
};
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const doc = (page: Page, key: string) => page.getByTestId('assistant-doc').and(page.locator(`[data-doc="${key}"]`)).last();

async function viewHas(page: Page, row: ReturnType<typeof doc>, text: string) {
  const [popup] = await Promise.all([page.waitForEvent('popup'), row.getByTestId('doc-view').click()]);
  await expect.poll(async () => (await popup.content().catch(() => '')).includes(text), { timeout: 15_000 }).toBe(true);
  await popup.close();
}
async function saved(page: Page, row: ReturnType<typeof doc>, name: string) {
  const [dl] = await Promise.all([page.waitForEvent('download'), row.getByTestId('doc-download').click()]);
  expect(dl.suggestedFilename()).toBe(name);
}

test.describe('Documents in the chat', () => {
  test('shipper: typed requests list LR, POD and invoice with View and Download; the shipment card has Documents', async ({ page, request }) => {
    const trip = await documentedTrip(request);
    const ewb = await recordEwayBill(request, trip.id);
    await loginUi(page, USERS.shipperHead, '/shipments');
    await page.getByTestId('assistant-open').click();

    await say(page, `show LR for ${trip.number}`);
    await expect(lastReply(page)).toContainText(`The LR for ${trip.number}`, { timeout: 30_000 });
    await expect(lastReply(page).getByTestId('assistant-doc')).toHaveCount(1);
    await viewHas(page, doc(page, 'LR'), trip.lrNumber);
    await saved(page, doc(page, 'LR'), `LR-${trip.lrNumber}.html`);

    // No number: the shipment of the last message.
    await say(page, 'download POD');
    await expect(lastReply(page)).toContainText('The POD for', { timeout: 30_000 });
    await saved(page, doc(page, 'POD'), `POD-${trip.number}.png`);
    await viewHas(page, doc(page, 'POD'), ''); // an image tab opens

    await say(page, `invoice for ${trip.number}`);
    await expect(lastReply(page)).toContainText(`The invoice for ${trip.number}`, { timeout: 30_000 });
    await viewHas(page, doc(page, 'INVOICE'), 'INVOICE');

    // The shipment card offers Documents with everything: LR, e-way bill (number only), POD, invoice.
    await say(page, trip.number);
    await lastReply(page).getByTestId('assistant-chip').filter({ hasText: 'Documents' }).click();
    await expect(lastReply(page)).toContainText(`Documents for ${trip.number}`, { timeout: 30_000 });
    for (const k of ['LR', 'EWAY', 'POD', 'INVOICE']) await expect(doc(page, k)).toBeVisible();
    await expect(doc(page, 'EWAY')).toContainText(ewb);
    await expect(doc(page, 'EWAY').getByTestId('doc-view')).toHaveCount(0);
  });

  test('shipper: a document that a shipment does not have is said plainly', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    await loginUi(page, USERS.shipperHead, '/shipments');
    await page.getByTestId('assistant-open').click();
    await say(page, `show POD for ${trip.number}`);
    await expect(lastReply(page)).toContainText(`${trip.number} has no POD yet`, { timeout: 30_000 });
    await expect(page.getByTestId('assistant-doc')).toHaveCount(0);
  });

  test('carrier: the LR issued on the shipment page arrives in the chat with View and Download', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: /Truck assigned · issue the LR/ })).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('assistant-open').click();
    await say(page, `show LR for ${trip.number}`);
    await expect(lastReply(page)).toContainText(`${trip.number} has no LR yet`, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Generate LR' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'LR issued.' })).toBeVisible();
    const issued = page.locator('[data-testid="assistant-message"]').filter({ has: page.getByTestId('assistant-doc') });
    await expect(issued).toHaveCount(1, { timeout: 30_000 });
    const lrNo = ((await page.getByRole('heading', { name: /^LR / }).textContent()) ?? '').replace('LR ', '').trim();
    await viewHas(page, issued.getByTestId('assistant-doc').first(), lrNo);
    await saved(page, issued.getByTestId('assistant-doc').first(), `LR-${lrNo}.html`);
    // Typed again later: the same LR, plus the e-way bill number via Documents.
    const ewb = await recordEwayBill(request, trip.id);
    await say(page, `show documents for ${trip.number}`);
    await expect(lastReply(page)).toContainText(`Documents for ${trip.number}`, { timeout: 30_000 });
    await expect(doc(page, 'EWAY')).toContainText(ewb);
  });

  test('driver: own trip LR and POD from the chat; the LR has no freight', async ({ page, request }) => {
    const d = await driverLogin(request);
    const trip = await driverTrip(request, d, 'delivered');
    const pod = await upload(request, d.token, `/driver/trips/${trip.id}/pod`, { photo: { name: 'pod.png', mimeType: 'image/png', buffer: PNG } });
    expect(pod.status(), await pod.text()).toBe(200);
    await page.goto('/driver/login');
    await page.getByRole('textbox', { name: 'Mobile number' }).fill(d.phone);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/driver$/);
    await page.getByTestId('assistant-open').click();
    await page.locator(`[data-testid="driver-chat-row"][data-chat="${trip.id}"]`).getByRole('button').click();
    const chat = page.getByTestId('driver-chat');
    await expect(chat).toContainText('The LR is ready.', { timeout: 30_000 });
    await chat.getByTestId('driver-docs').first().getByTestId('doc-view').click({ trial: true });

    await say(page, 'download pod');
    const pods = chat.getByTestId('driver-docs').filter({ has: page.locator('[data-doc="POD"]') });
    await expect(pods).toHaveCount(1, { timeout: 30_000 });
    const [dl] = await Promise.all([page.waitForEvent('download'), pods.getByTestId('doc-download').click()]);
    expect(dl.suggestedFilename()).toBe(`POD-${trip.number}.png`);

    await say(page, 'show lr');
    const lrs = chat.getByTestId('driver-docs').filter({ has: page.locator('[data-doc="LR"]') }).last();
    await expect(lrs).toContainText(trip.lrNumber, { timeout: 30_000 });
    const [popup] = await Promise.all([page.waitForEvent('popup'), lrs.getByTestId('doc-view').click()]);
    await expect.poll(async () => (await popup.content().catch(() => '')).includes(trip.lrNumber), { timeout: 15_000 }).toBe(true);
    expect(await popup.content()).not.toMatch(/₹|contract rate|quoted rate/);
  });
});

// Keep the shipper client import used (lint) when only some tests run.
void asUser;
