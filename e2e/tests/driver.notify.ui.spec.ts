import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { choice, lastReply, quietNotices, replies, settled, tapChoice } from './assistant.chat.helpers';
import { awardedTrip, bookPune, refs } from './trips.helpers';
import { freshFleet } from './lr.helpers';
import { db, joinApp, removeLogin } from './driver.notify.helpers';

/** Carrier chat after an assignment: says when the driver will not see it, with the app invite. */
async function openAssistant(page: Page) {
  await loginUi(page, USERS.carrierTraffic);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(page.getByTestId('assistant-panel')).toBeVisible();
}

/**
 * A fresh truck and driver that come first in the chat's pick lists (they show 12 rows, and the test database fills
 * up with fleets): the truck gets a number that sorts first and this driver as its usual one.
 */
async function firstFleet(request: APIRequestContext) {
  const f = await freshFleet(request);
  const n = String(Math.floor(1000 + Math.random() * 9000));
  db(`await p.truck.update({where:{id:'${f.truck.id}'},data:{number:'AA01AA${n}',usualDriverId:'${f.driver.id}'}})`);
  return { driver: f.driver, truck: { id: f.truck.id, number: `AA 01 AA ${n}` } };
}

/** The one-tap path: Accept in the chat, Change, then this truck and driver (no card). */
async function assignOneTap(page: Page, request: APIRequestContext, f: Awaited<ReturnType<typeof freshFleet>>) {
  const anita = await asUser(request, USERS.shipperHead);
  const trip = await bookPune(anita, await refs(anita));
  await openAssistant(page);
  await tapChoice(page, 'Available shipments');
  await tapChoice(page, trip.number);
  await tapChoice(page, /^Accept at ₹/);
  await tapChoice(page, 'Change');
  await tapChoice(page, new RegExp(`^${f.truck.number}`)); // not the "Suggested:" row
  await tapChoice(page, f.driver.name);
  await expect(lastReply(page)).toContainText(`to ${trip.number}`);
  return trip;
}

const stored = (page: Page) => page.evaluate(() => JSON.stringify(window.sessionStorage));

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('Carrier chat: driver app login after assigning', () => {
  test('no login: says so, makes the link in the chat, and never saves it', async ({ page, request }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const f = await firstFleet(request);
    removeLogin(f.driver.id);
    await assignOneTap(page, request, f);
    await expect(lastReply(page)).toContainText('has no app login, so they were not notified');

    await choice(page, 'Invite driver to the app').click();
    const link = page.getByTestId('assistant-invite-link');
    await expect(link).toHaveValue(/\/invite\/\S+$/);
    const url = await link.inputValue();
    const token = url.split('/').pop()!;
    await page.getByTestId('assistant-invite-copy').click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
    await expect(lastReply(page)).not.toContainText(token);

    // The saved chat keeps the message without the link, and offers a new one.
    await expect.poll(() => stored(page)).toContain('Invite link for');
    expect(await stored(page)).not.toContain(token);
    await page.reload();
    await expect(replies(page).filter({ hasText: 'Invite link for' })).toHaveCount(1);
    await expect(page.getByTestId('assistant-invite-link')).toHaveCount(0);
    await expect(choice(page, 'Make a new link')).toHaveCount(1);
  });

  test('invited, confirmed on a card: says they have not joined; a refused invite shows the server’s words', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const f = await firstFleet(request);
    await openAssistant(page);
    await tapChoice(page, 'Assign truck and driver');
    await tapChoice(page, trip.number);
    await tapChoice(page, 'Assign truck and driver');
    await tapChoice(page, new RegExp(`^${f.truck.number}`)); // not the "Suggested:" row
    await tapChoice(page, f.driver.name);
    await lastReply(page).getByTestId('assistant-action-confirm').click();
    await expect(lastReply(page)).toContainText('has not joined the app yet');
    await expect(lastReply(page)).toContainText('A new link stops the old one working');

    db(`await p.driver.update({where:{id:'${f.driver.id}'},data:{phone:'123'}})`);
    await settled(page);
    await choice(page, 'Invite driver to the app').click();
    await expect(lastReply(page)).toContainText("Add the driver's 10-digit mobile number first.");
  });

  test('an invite tapped after the driver joined makes no reset link', async ({ page, request }) => {
    const f = await firstFleet(request);
    await assignOneTap(page, request, f);
    await expect(choice(page, 'Invite driver to the app')).toHaveCount(1);
    await joinApp(request, f.driver.id);
    await choice(page, 'Invite driver to the app').click();
    await expect(lastReply(page)).toContainText('is already on the app. To reset their password, use Fleet > Drivers.');
    await expect(page.getByTestId('assistant-invite-link')).toHaveCount(0);
    expect(db(`const u=await p.user.findUnique({where:{driverId:'${f.driver.id}'}});console.log(String(u.inviteToken===null))`)).toBe('true');
  });

  test('an active driver: no warning and no invite', async ({ page, request }) => {
    const f = await firstFleet(request);
    await joinApp(request, f.driver.id);
    await assignOneTap(page, request, f);
    await expect(choice(page, 'Issue LR')).toHaveCount(1);
    await expect(lastReply(page)).not.toContainText(/app login|joined the app/);
    await expect(choice(page, 'Invite driver to the app')).toHaveCount(0);
  });
});
