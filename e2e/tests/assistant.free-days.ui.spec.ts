import type { Page } from '@playwright/test';
import { LOC, USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { addDriver, addTruck, busyTrip, dbJson, giveFleet } from './fleet.helpers';

/**
 * Fast booking when no carrier has a free truck and driver on the chosen day: the chat says so, offers the nearest days
 * that have one as taps (bold in the message), and booking works after tapping one, at the same time of day.
 */
const IST = (days = 0) => new Date(Date.now() + 5.5 * 3600_000 + days * 86400_000).toISOString().slice(0, 10);
const letters = () => Array.from({ length: 7 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const phone = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const summary = (page: Page) => page.getByTestId('assistant-action-card').last();
const panel = (page: Page) => page.getByTestId('assistant-panel');
const asked = (page: Page, text: string | RegExp) => expect(lastReply(page)).toContainText(text);
async function typeIn(page: Page, text: string) {
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-input').press('Enter');
}
/** A route of its own with one carrier whose only driver is busy from yesterday to day 4: free again from day 5. */
async function busyRoute(request: import('@playwright/test').APIRequestContext) {
  const anita = await asUser(request, USERS.shipperHead);
  const o = cap(letters());
  const d = cap(letters());
  const addr = async (name: string, city: string, kind: string) =>
    (await (await anita.post('/addresses', { ...LOC, name: `${name} ${uniq()}`, city, line1: 'Test road', kind })).json()).address as { name: string; city: string };
  const pickup = await addr('Free pickup', o, 'PICKUP');
  const drop = await addr('Free drop', d, 'DROP');
  const carrier = (await (await anita.post('/carriers', { name: `Day Carrier ${uniq()}`, phone: phone() })).json()).carrier as { id: string; name: string };
  const types = dbJson<{ name: string }[]>("out(await p.truckType.findMany({ where: { isActive: true }, select: { name: true } }));").map((t) => t.name);
  const put = await anita.put(`/rate-cards/${carrier.id}`, { lines: types.map((truckType, i) => ({ origin: o, destination: d, truckType, rate: 20000 + i * 100, transitDays: 1 })) });
  expect([200, 201], await put.text()).toContain(put.status());
  giveFleet([carrier.id], null, 0); // a truck of every type, no driver yet
  const driver = addDriver(carrier.id);
  const truck = addTruck(carrier.id, types[0]);
  busyTrip(USERS.shipperHead.email, carrier.id, truck.id, driver.id, IST(-1)); // busy yesterday to tomorrow
  busyTrip(USERS.shipperHead.email, carrier.id, truck.id, driver.id, IST(2)); // busy day 2 to day 4
  return { pickup, drop, carrier };
}

test.describe('Fast booking: no carrier free that day', () => {
  test('says so with the nearest free days as taps, and booking works after tapping one', async ({ page, request }) => {
    const { pickup, drop, carrier } = await busyRoute(request);
    await loginUi(page, USERS.shipperHead);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByTestId('assistant-open').click();
    await expect(panel(page)).toBeVisible();
    // The greeting may be followed by an updates digest: the Book a shipment tap is the first one in the chat.
    await panel(page).getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ }).first().click();
    await asked(page, 'Pickup from?');
    await typeIn(page, `${pickup.name}, ${pickup.city}`);
    await asked(page, 'Drop to?');
    await typeIn(page, `${drop.name}, ${drop.city}`);
    await asked(page, 'Material?');
    await typeIn(page, 'Rice bags');
    await asked(page, 'Weight?');
    await typeIn(page, '8 tonnes');
    await asked(page, 'Pickup time?');
    await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in

    // Nobody is free on any of the first pickup days: the message, no card, and the free days to tap.
    await asked(page, /No carrier has a free truck and driver on \w{3} \d+ \w{3}\. Free on: /);
    await expect(summary(page)).toHaveCount(0);
    await expect(lastReply(page).locator('strong')).toHaveCount(4); // the day asked and the three free days, bold
    await expect(panel(page)).not.toContainText(/Day Carrier|\b[MS]XL\b|\d+\s*ft\b/); // no carrier, truck or driver is named
    const first = lastReply(page).getByTestId('assistant-chip').first();
    const label = ((await first.textContent()) ?? '').trim();
    expect(label).toMatch(/^\w{3} \d+ \w{3}$/);
    await first.click();

    // The same booking on that day, at the same time: the card, with the carrier that is free then.
    await expect(summary(page)).toBeVisible();
    await expect(lastReply(page)).toContainText('1 carrier');
    await expect(summary(page).locator('fieldset')).toContainText(carrier.name);
    await expect(summary(page).getByTestId('assistant-action-confirm')).toBeEnabled();
    await summary(page).getByTestId('assistant-action-confirm').click();
    await expect(summary(page)).toHaveAttribute('data-status', 'CONFIRMED');
    const number = /SH-\d+/.exec((await summary(page).getByTestId('assistant-action-result').textContent()) ?? '')![0];
    const anita = await asUser(request, USERS.shipperHead);
    const list = (await (await anita.get(`/trips?q=${number}`)).json()) as { trips: { id: string; number: string }[] };
    const trip = (await (await anita.get(`/trips/${list.trips.find((t) => t.number === number)!.id}`)).json()).trip as { pickupDate: string; reportingAt: string };
    expect(trip.pickupDate.slice(0, 10)).toBe(IST(5)); // yesterday..day 4 are busy; day 5 is the first free day
    expect(trip.reportingAt.slice(11, 16)).toMatch(/^\d{2}:\d{2}$/);
  });
});

test.describe('Fast booking: too heavy for every truck', () => {
  test('says the weight is the problem, asks the weight again, and books a lighter load', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const o = cap(letters());
    const d = cap(letters());
    const addr = async (name: string, city: string, kind: string) =>
      (await (await anita.post('/addresses', { ...LOC, name: `${name} ${uniq()}`, city, line1: 'Test road', kind })).json()).address as { name: string; city: string };
    const pickup = await addr('Heavy pickup', o, 'PICKUP');
    const drop = await addr('Heavy drop', d, 'DROP');
    const carrier = (await (await anita.post('/carriers', { name: `Small Carrier ${uniq()}`, phone: phone() })).json()).carrier as { id: string };
    const put = await anita.put(`/rate-cards/${carrier.id}`, { lines: [{ origin: o, destination: d, truckType: '32ft MXL', rate: 20000, transitDays: 1 }] });
    expect([200, 201], await put.text()).toContain(put.status());
    const truck = addTruck(carrier.id, '32ft MXL', 7000);
    const driver = addDriver(carrier.id);
    busyTrip(USERS.shipperHead.email, carrier.id, truck.id, driver.id, IST(30)); // worked with: the limit may be said

    await loginUi(page, USERS.shipperHead);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByTestId('assistant-open').click();
    await panel(page).getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ }).first().click();
    await asked(page, 'Pickup from?');
    await typeIn(page, `${pickup.name}, ${pickup.city}`);
    await asked(page, 'Drop to?');
    await typeIn(page, `${drop.name}, ${drop.city}`);
    await asked(page, 'Material?');
    await typeIn(page, 'Rice bags');
    await asked(page, 'Weight?');
    await typeIn(page, '10 tonnes');
    await asked(page, 'Pickup time?');
    await lastReply(page).getByTestId('assistant-picker-ok').click();

    await asked(page, `10 t is too heavy for the trucks available on ${o} → ${d}. Try 7 t or less per truck`);
    await expect(lastReply(page)).not.toContainText(/try another date|Pickup time/);
    await expect(summary(page)).toHaveCount(0);
    await typeIn(page, '5 tonnes');
    await expect(summary(page)).toBeVisible();
  });
});
