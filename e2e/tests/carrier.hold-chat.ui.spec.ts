import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { choice, lastReply, quietNotices, settled, tapChoice } from './assistant.chat.helpers';
import { refs, shipperHead } from './trips.helpers';
import { freshFleet, loadedTrip } from './lr.helpers';
import { db, removeLogin } from './driver.notify.helpers';

/** A shipment on hold can be worked from the carrier chat: propose a fix, then resume. */
async function heldTrip(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await loadedTrip(request, anita, await refs(anita));
  const divya = await asUser(request, USERS.carrierTraffic);
  const res = await divya.post(`/carrier/loads/${trip.id}/exceptions`, { kind: 'BREAKDOWN', description: 'Clutch failure near Kurnool' });
  expect(res.status(), await res.text()).toBe(201);
  return { ...trip, exceptionId: (await res.json()).exceptionId as string };
}

const type = async (page: Page, text: string) => {
  await settled(page);
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-input').press('Enter');
};

async function openLoad(page: Page, number: string) {
  await loginUi(page, USERS.carrierTraffic);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await type(page, number);
  await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(number);
}

async function confirm(page: Page) {
  await lastReply(page).getByTestId('assistant-action-confirm').click();
}

const loadOf = async (request: APIRequestContext, id: string) =>
  (await (await (await asUser(request, USERS.carrierTraffic)).get(`/carrier/loads/${id}`)).json()).load;

/** Repair on the spot, described by typing, with no new ETA. Leaves the cost question open. */
async function proposeRepair(page: Page) {
  await tapChoice(page, /^Propose a fix/);
  await tapChoice(page, 'Repair on the spot');
  await expect(lastReply(page)).toContainText('What will you do?');
  await type(page, 'Mechanic on the way');
  await expect(lastReply(page)).toContainText('new arrival time');
  await tapChoice(page, /Skip/);
  await expect(lastReply(page)).toContainText('extra cost');
}

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('Carrier chat: a shipment on hold', () => {
  test('propose a repair and resume the trip', async ({ page, request }) => {
    const trip = await heldTrip(request);
    await openLoad(page, trip.number);
    await proposeRepair(page);
    await tapChoice(page, /Skip/);
    await expect(lastReply(page).getByTestId('assistant-action-card')).toContainText('Mechanic on the way');
    await confirm(page);
    await expect(lastReply(page)).toContainText('resume the trip');
    await expect(choice(page, 'Change the fix')).toHaveCount(1);
    await tapChoice(page, 'Fix done: resume trip');
    await tapChoice(page, /Skip/);
    await confirm(page);
    await expect.poll(async () => (await loadOf(request, trip.id)).panel).toBe('transit');
  });

  test('a cost the shipper pays waits for their approval: only Change the fix', async ({ page, request }) => {
    const trip = await heldTrip(request);
    await openLoad(page, trip.number);
    await proposeRepair(page);
    await type(page, '3000');
    await expect(lastReply(page)).toContainText('Who pays');
    await tapChoice(page, /shipper pays/);
    await confirm(page);
    await expect(lastReply(page)).toContainText('yet to approve the extra cost');
    await expect(choice(page, 'Change the fix')).toHaveCount(1);
    await expect(choice(page, /resume trip/)).toHaveCount(0);
  });

  test('swap with no free truck says so and another fix still works', async ({ page, request }) => {
    const trip = await heldTrip(request);
    // A carrier with a single truck: nothing to swap to (the shared test fleet always has spares).
    await page.route(`**/api/carrier/loads/${trip.id}`, async (route) => {
      const body = await (await route.fetch()).json();
      body.load.execution.swapOptions.trucks = [];
      await route.fulfill({ json: body });
    });
    await openLoad(page, trip.number);
    await tapChoice(page, /^Propose a fix/);
    await tapChoice(page, 'Swap the truck');
    await expect(lastReply(page)).toContainText('No truck is free to swap to');
    await tapChoice(page, 'Wait');
    await expect(lastReply(page)).toContainText('What will you do?');
  });

  test('a swap resumed in the chat warns when the new driver is not on the app', async ({ page, request }) => {
    const trip = await heldTrip(request);
    const next = await freshFleet(request);
    removeLogin(next.driver.id);
    const divya = await asUser(request, USERS.carrierTraffic);
    const res = await divya.post(`/carrier/exceptions/${trip.exceptionId}/proposal`, {
      fix: 'SWAP', label: 'Swap to a spare truck', payer: 'CARRIER', swap: { truckId: next.truck.id, driverId: next.driver.id },
    });
    expect(res.status(), await res.text()).toBe(200);
    await openLoad(page, trip.number);
    await tapChoice(page, 'Fix done: resume trip');
    await tapChoice(page, /Skip/);
    await confirm(page);
    await expect(lastReply(page)).toContainText('has no app login, so they were not notified');
    await expect(choice(page, 'Invite driver to the app')).toHaveCount(1);
  });

  test('a resume card goes stale when the fix is changed after it was shown', async ({ page, request }) => {
    const trip = await heldTrip(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const propose = async (label: string) =>
      expect((await divya.post(`/carrier/exceptions/${trip.exceptionId}/proposal`, { fix: 'REPAIR', label, payer: 'CARRIER' })).status()).toBe(200);
    await propose('Roadside repair');
    await openLoad(page, trip.number);
    await tapChoice(page, 'Fix done: resume trip');
    await tapChoice(page, /Skip/);
    await expect(lastReply(page).getByTestId('assistant-action-card')).toContainText('Roadside repair');
    // Same problem, same state, another fix.
    await propose('Tow to the workshop');
    const answer = page.waitForResponse((r) => /\/assistant\/actions\/[^/]+\/confirm/.test(r.url()));
    await confirm(page);
    const res = await answer;
    expect(res.status()).toBe(409);
    expect((await res.json()).error.code).toBe('ACTION_STALE');
    expect((await loadOf(request, trip.id)).panel).toBe('hold');
  });

  test('a refused delivery offers no fix: the shipper decides', async ({ page, request }) => {
    const trip = await heldTrip(request);
    db(`await p.tripException.update({where:{id:'${trip.exceptionId}'},data:{kind:'REFUSED'}})`);
    await openLoad(page, trip.number);
    await expect(lastReply(page)).toContainText('The shipper decides what happens next');
    await expect(choice(page, /Propose|Change the fix|resume/)).toHaveCount(0);
  });
});
