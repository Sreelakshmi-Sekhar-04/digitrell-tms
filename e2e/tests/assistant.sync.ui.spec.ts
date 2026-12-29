import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { bookPune, refs, shipperHead } from './trips.helpers';

/** The chat and the web app are one flow: a change on either shows on the other without a reload (lib/dataSync.ts). */
const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const offerMsg = (page: Page, n: string) => replies(page).filter({ hasText: `New load ${n}` });
const option = (m: ReturnType<typeof offerMsg>, name: string | RegExp) => m.getByTestId('assistant-chip').filter({ hasText: name });
const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const docs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };

/** A fresh truck and its usual driver, the smallest that fits `kg`, so the suggestion is known. */
async function fleet(request: Parameters<typeof asUser>[0], kg: number) {
  const vijay = await asUser(request, USERS.carrier);
  const d = (await (await vijay.post('/carrier/drivers', { name: `Sync Driver ${uniq()}`, phone: `+9190${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, licenceNumber: `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`, licenceClass: 'HGV', licenceExpiry: day(700) })).json()).driver as { id: string };
  const t = (await (await vijay.post('/carrier/trucks', { number: `TN${10 + Math.floor(Math.random() * 89)}SY${1000 + Math.floor(Math.random() * 8999)}`, truckType: '32ft SXL', ownership: 'OWN', capacityKg: kg, usualDriverId: d.id, ...docs })).json()).truck as { id: string; number: string };
  await vijay.post('/notifications/read-all');
  return { vijay, truck: t };
}
async function newOffer(request: Parameters<typeof asUser>[0], kg: number) {
  const f = await fleet(request, kg);
  const anita = await shipperHead(request);
  await anita.post('/notifications/read-all');
  const trip = await bookPune(anita, await refs(anita), { weightTonnes: kg / 1000 });
  return { ...f, anita, trip };
}

test.describe('Chat and web app stay in sync', () => {
  test('accepting on the Shipments page: the chat card loses its live Accept and says what is next', async ({ page, request }) => {
    const { trip, truck } = await newOffer(request, 5850);
    await loginUi(page, USERS.carrier, `/carrier/shipments/${trip.id}`);
    await page.getByTestId('assistant-open').click();
    await expect(offerMsg(page, trip.number)).toHaveCount(1, { timeout: 45_000 });
    await expect(option(offerMsg(page, trip.number), 'Accept')).toBeEnabled();
    await page.getByRole('button', { name: /^Accept ₹/ }).click();
    await expect(option(offerMsg(page, trip.number), 'Accept')).toHaveCount(0, { timeout: 15_000 });
    const follow = replies(page).filter({ hasText: `${trip.number} accepted on the Shipments page` });
    await expect(follow).toHaveCount(1, { timeout: 15_000 });
    await expect(follow).toContainText(`Assign truck for ${trip.number}`);
    await expect(follow).toContainText(truck.number);
    for (const b of ['Assign', 'Change', 'Later']) await expect(option(follow, new RegExp(`^${b}$`))).toHaveCount(1);
    await page.waitForTimeout(2500); // no second follow-up for the same change
    await expect(follow).toHaveCount(1);
  });

  test('accepting and assigning in the chat updates the open shipment page with no reload', async ({ page, request }) => {
    const { trip, truck } = await newOffer(request, 5750);
    await loginUi(page, USERS.carrier, `/carrier/shipments/${trip.id}`);
    await expect(page.getByRole('button', { name: /^Accept ₹/ })).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('assistant-open').click();
    await expect(offerMsg(page, trip.number)).toHaveCount(1, { timeout: 45_000 });
    await option(offerMsg(page, trip.number), 'Accept').click();
    await expect(page.getByRole('heading', { name: /You won this shipment/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /^Accept ₹/ })).toHaveCount(0);
    await option(replies(page).filter({ hasText: `Assign truck for ${trip.number}` }), /^Assign$/).click();
    await expect(page.getByRole('main')).toContainText(truck.number, { timeout: 15_000 });
  });

  test('two tabs: a change in tab B shows in tab A (its page and its chat)', async ({ page, context, request }) => {
    const { trip } = await newOffer(request, 5650);
    // Tab A: the chat is open and has told the offer (a notice is told once per user, so tab B will not tell it again).
    await loginUi(page, USERS.carrier, `/carrier/shipments/${trip.id}`);
    await expect(page.getByRole('button', { name: /^Accept ₹/ })).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('assistant-open').click();
    await expect(offerMsg(page, trip.number)).toHaveCount(1, { timeout: 45_000 });
    // Tab B: the same shipment; accept there.
    const b = await context.newPage();
    await b.goto(`/carrier/shipments/${trip.id}`);
    await b.getByRole('button', { name: /^Accept ₹/ }).click();
    await expect(b.getByRole('heading', { name: /You won this shipment/ })).toBeVisible();
    // Tab A follows without a reload: its page, and its chat card plus one follow-up.
    await page.bringToFront();
    await expect(page.getByRole('heading', { name: /You won this shipment/ })).toBeVisible({ timeout: 15_000 });
    await expect(option(offerMsg(page, trip.number), 'Accept')).toHaveCount(0, { timeout: 15_000 });
    await expect(replies(page).filter({ hasText: `${trip.number} accepted on the Shipments page` })).toHaveCount(1, { timeout: 15_000 });
  });
});
