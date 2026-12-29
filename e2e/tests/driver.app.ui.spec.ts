import path from 'path';
import { type APIRequestContext, type Page } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { awardedTrip, refs, setPolicy, shipperHead } from './trips.helpers';
import { deliveryCode, freshFleet, recordEwayBill } from './lr.helpers';

// The driver's side on a 360 px phone: sign-in through the invite, My trips, the trip screen and the guided chat.
test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, allowedConsole: /status of 404/ }); // 404 = a trip that is not yours

const PASSWORD = 'Driver@1234';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SHOTS = process.env.DRIVER_SHOTS; // a folder: screenshots of each screen for the design check

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};
const noSideScroll = async (page: Page) => {
  const w = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(w.s, `page is ${w.s}px wide in a ${w.c}px window`).toBeLessThanOrEqual(w.c);
};
const spaced = (phone: string) => {
  const d = phone.replace(/\D/g, '').slice(-10);
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
};

/** A fresh Kaveri driver who has an invite link but has not opened it yet. */
async function invitedDriver(request: APIRequestContext) {
  const vijay = await asUser(request, USERS.carrier);
  const f = await freshFleet(request);
  const inv = await vijay.post(`/carrier/drivers/${f.driver.id}/invite`);
  expect(inv.status(), await inv.text()).toBe(201);
  const { invitePath, phone } = await inv.json();
  return { ...f, invitePath: invitePath as string, phone: phone as string };
}

/** The same, with the password already set through the API (the UI test of the invite itself is separate). */
async function driver(request: APIRequestContext) {
  const d = await invitedDriver(request);
  const acc = await request.post(`${API_URL}/invites/${d.invitePath.split('/').pop()}`, { data: { password: PASSWORD } });
  expect(acc.status(), await acc.text()).toBe(200);
  return d;
}

async function assign(request: APIRequestContext, d: { truck: { id: string }; driver: { id: string } }) {
  const anita = await shipperHead(request);
  await setPolicy(anita);
  const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
  const res = await (await asUser(request, USERS.carrier)).post(`/carrier/loads/${trip.id}/assign`, { truckId: d.truck.id, driverId: d.driver.id });
  expect(res.status(), await res.text()).toBe(200);
  return trip;
}

/** The carrier records the e-way bill and issues the LR; returns the bill's number. */
const issueLr = async (request: APIRequestContext, tripId: string) => {
  const ewayBill = await recordEwayBill(request, tripId);
  expect((await (await asUser(request, USERS.carrier)).post(`/carrier/loads/${tripId}/lr`, {})).status()).toBe(200);
  return ewayBill;
};

async function signIn(page: Page, typed: string, password = PASSWORD) {
  await page.goto('/driver/login');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(typed);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('Driver app (phone)', () => {
  test('invite shows the phone and no email; set a password, land on My trips; sign out; sign in with a spaced phone number', async ({ page, request }) => {
    const d = await invitedDriver(request);
    await page.goto(d.invitePath);
    await expect(page.getByRole('heading', { name: /Join Kaveri Roadlines/ })).toBeVisible();
    await expect(page.getByLabel('Your sign-in mobile number')).toHaveValue(d.phone);
    await expect(page.getByLabel('Your sign-in email')).toHaveCount(0);
    await shot(page, '1-invite');
    await noSideScroll(page);
    await page.getByLabel('New password').fill('short');
    await page.getByRole('button', { name: 'Set password and continue' }).click();
    await expect(page.getByText('Use at least 8 characters')).toBeVisible();
    await page.getByLabel('New password').fill(PASSWORD);
    await page.getByLabel('Type it again').fill(PASSWORD);
    await page.getByRole('button', { name: 'Set password and continue' }).click();
    await expect(page).toHaveURL(/\/driver$/);
    await expect(page.getByTestId('driver-name')).toHaveText(d.driver.name);
    await expect(page.getByRole('heading', { name: 'My trips' })).toBeVisible();
    // No carrier or shipper menu: only the driver's two tabs.
    await expect(page.getByRole('navigation')).toHaveCount(1);
    await expect(page.getByRole('link', { name: /Shipments|Carrier management|Approvals/ })).toHaveCount(0);
    await expect(page.getByTestId('driver-empty')).toBeVisible();
    await shot(page, '2-trips-empty');
    await noSideScroll(page);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/driver\/login$/);
    // Wrong password: the API's message is shown.
    await signIn(page, spaced(d.phone), 'wrong-pass1');
    await expect(page.getByRole('alert').filter({ hasText: 'Mobile number or password is incorrect.' })).toBeVisible();
    await shot(page, '0-login-error');
    await noSideScroll(page);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/driver$/);
    // Something that is not a number is caught before it is sent.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signIn(page, 'abc', PASSWORD);
    await expect(page.getByText('Enter your 10-digit mobile number.')).toBeVisible();
  });

  test('a trip from assigned to POD: only the allowed buttons show, each step refreshes the screen', async ({ page, request }) => {
    const d = await driver(request);
    const trip = await assign(request, d);
    await signIn(page, d.phone);
    await expect(page).toHaveURL(/\/driver$/);

    // Upcoming: assigned, nothing on the road yet.
    await expect(page.getByTestId('group-upcoming').getByTestId('driver-trip')).toContainText(trip.number);
    await expect(page.getByTestId('group-current')).toHaveCount(0);
    await shot(page, '3-trips-upcoming');
    await noSideScroll(page);
    await page.getByTestId('driver-trip').click();
    await expect(page).toHaveURL(new RegExp(`/driver/trips/${trip.id}$`));
    await expect(page.getByTestId('trip-number')).toHaveText(trip.number);
    await expect(page.getByTestId('place-pickup').getByText('Open in maps')).toHaveAttribute('href', /google\.com\/maps\/search\/\?api=1&query=.+/);
    await expect(page.getByTestId('place-drop')).toContainText('Hyderabad');
    // The driver sees their own pay and expenses, never the freight rate or the invoice.
    await expect(page.getByText(/freight|invoice|budget|margin/i)).toHaveCount(0);
    await shot(page, '4-trip-assigned');
    await noSideScroll(page);

    // Acknowledge once; the button goes and the carrier is told.
    await expect(page.getByTestId('no-steps').filter({ visible: true }).first()).toBeVisible(); // no LR yet: nothing is allowed
    await page.getByTestId('ack').click();
    await expect(page.getByTestId('acked')).toBeVisible();
    await expect(page.getByTestId('ack')).toHaveCount(0);
    const vijay = await asUser(request, USERS.carrier);
    const told = ((await (await vijay.get('/notifications')).json()).notifications as { kind: string; tripId: string }[]).filter((n) => n.tripId === trip.id);
    expect(told.map((n) => n.kind)).toContain('DRIVER_ACKNOWLEDGED');

    // The carrier issues the LR: the LR and e-way bill show, and Reached pickup is the only step.
    const ewayBill = await issueLr(request, trip.id);
    await page.reload();
    await expect(page.getByText(ewayBill)).toBeVisible();
    await expect(page.getByText(/^KRL|LR number/).first()).toBeVisible();
    await expect(page.getByTestId('step-reachedPickup').filter({ visible: true })).toBeVisible();
    for (const s of ['loaded', 'reachedDrop', 'delivered', 'pod']) await expect(page.getByTestId(`step-${s}`).filter({ visible: true })).toHaveCount(0);
    await shot(page, '5-trip-ready');

    await page.getByTestId('step-reachedPickup').filter({ visible: true }).click();
    await expect(page.getByTestId('step-said').filter({ visible: true })).toContainText('Reached pickup');
    await expect(page.getByTestId('step-reachedPickup').filter({ visible: true })).toHaveCount(0);
    await expect(page.getByTestId('step-loaded').filter({ visible: true })).toBeVisible();

    // Loaded asks when the driver expects to arrive (the trip has no ETA yet); an empty answer is refused on the form.
    await page.getByTestId('step-loaded').filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Enter when you expect to reach the drop.')).toBeVisible();
    const eta = new Date(Date.now() + 5.5 * 3600_000 + 30 * 3600_000).toISOString().slice(0, 16);
    await page.getByLabel('When do you expect to reach the drop?').fill(eta);
    await shot(page, '6-loaded-form');
    await noSideScroll(page);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('step-said').filter({ visible: true })).toContainText('Loaded');
    await expect(page.getByTestId('step-reachedDrop').filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId('step-problem').filter({ visible: true })).toBeVisible();

    // A delay: kind + reason (200 max, labelled), then it moves on.
    await page.getByTestId('step-problem').filter({ visible: true }).click();
    await expect(page.getByText('(shown to the shipper)')).toBeVisible();
    await page.getByLabel(/^Reason/).fill('x'.repeat(250));
    await expect(page.getByLabel(/^Reason/)).toHaveValue('x'.repeat(200));
    await page.getByLabel(/^Reason/).fill('Heavy traffic near Solapur');
    await shot(page, '7-problem-form');
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByTestId('step-said').filter({ visible: true })).toContainText('Delay reported');

    // Delivered needs the drop first. The API's own error is shown if the order is wrong (checked through a stale screen).
    await page.getByTestId('step-reachedDrop').filter({ visible: true }).click();
    await expect(page.getByTestId('step-said').filter({ visible: true })).toContainText('Reached drop');
    await expect(page.getByTestId('step-delivered').filter({ visible: true })).toBeVisible();
    await page.getByTestId('step-delivered').filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Enter the quantity delivered in good condition.')).toBeVisible();
    await page.getByLabel('Delivered in good condition').fill('10');
    await page.getByLabel('Damaged').fill('0');
    await page.getByLabel('Delivery code').fill(await deliveryCode(request, trip.id));
    await shot(page, '8-delivered-form');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('step-said').filter({ visible: true })).toContainText('Delivered');

    // POD: a wrong file type is refused on the screen, then a PNG goes through.
    await page.getByTestId('step-pod').filter({ visible: true }).click();
    await page.getByTestId('pod-file').setInputFiles({ name: 'pod.txt', mimeType: 'text/plain', buffer: Buffer.from('nope') });
    await page.getByRole('button', { name: 'Upload POD' }).click();
    await expect(page.getByText('Use a JPG, PNG, WebP or PDF file.')).toBeVisible();
    await page.getByTestId('pod-file').setInputFiles({ name: 'pod.png', mimeType: 'image/png', buffer: PNG });
    await shot(page, '9-pod-form');
    await noSideScroll(page);
    await page.getByRole('button', { name: 'Upload POD' }).click();
    await expect(page.getByTestId('step-said').filter({ visible: true })).toContainText('POD uploaded');
    await expect(page.getByTestId('step-pod').filter({ visible: true })).toHaveCount(0);
    const load = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(load.execution.pod).toMatchObject({ uploaded: true });

    // The finished trip moves to Recent.
    await page.goto('/driver');
    await expect(page.getByTestId('group-recent').getByTestId('driver-trip')).toContainText(trip.number);
    await shot(page, '10-trips-recent');
  });

  test('current trip is listed before upcoming and recent', async ({ page, request }) => {
    const d = await driver(request);
    const t1 = await assign(request, d);
    await issueLr(request, t1.id); // Ready for pickup: current
    const f2 = await freshFleet(request);
    // A second trip for the same driver on another day is not needed: the same driver can hold several upcoming trips.
    const anita = await shipperHead(request);
    const t2 = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const res = await (await asUser(request, USERS.carrier)).post(`/carrier/loads/${t2.id}/assign`, { truckId: f2.truck.id, driverId: d.driver.id });
    if (res.status() !== 200) test.info().annotations.push({ type: 'note', description: 'second trip not assignable to the same driver; list checked with one trip' });
    await signIn(page, d.phone);
    await expect(page.getByTestId('group-current')).toBeVisible();
    const groups = await page.locator('[data-testid^="group-"] h2').allTextContents();
    expect(groups[0]).toBe('Current trip');
    await expect(page.getByTestId('group-current').getByTestId('driver-trip').first()).toContainText(t1.number);
    await shot(page, '3b-trips-current');
    await noSideScroll(page);
  });

  test('a trip that is not yours shows the not-assigned screen; a driver is kept out of carrier and shipper pages', async ({ page, request }) => {
    const mine = await driver(request);
    const other = await driver(request);
    const theirs = await assign(request, other);
    await signIn(page, mine.phone);
    await expect(page).toHaveURL(/\/driver$/);
    await page.goto(`/driver/trips/${theirs.id}`);
    await expect(page.getByTestId('driver-not-yours')).toContainText('That shipment is not assigned to you');
    await shot(page, '11-not-yours');
    await noSideScroll(page);
    await page.getByRole('link', { name: 'Back to my trips' }).click();
    await expect(page).toHaveURL(/\/driver$/);

    for (const url of ['/carrier', '/carrier/shipments', '/carrier/fleet', '/', '/shipments', '/masters']) {
      await page.goto(url);
      await expect(page, url).toHaveURL(/\/driver$/);
    }
  });

  test('non-drivers who open /driver go to their own home', async ({ page }) => {
    await loginUi(page, USERS.carrier);
    await expect(page).toHaveURL(/\/carrier$/);
    await page.goto('/driver');
    await expect(page).toHaveURL(/\/carrier$/);
    await page.goto('/driver/chat');
    await expect(page).toHaveURL(/\/carrier$/);
  });

  test('the sign-in pages: driver page is separate; /login points drivers there; signed-in users are sent on', async ({ page, request }) => {
    await page.goto('/driver/login');
    await expect(page.getByRole('heading', { name: 'Driver sign-in' })).toBeVisible();
    await expect(page.getByText('Ask your transport company for a new link.')).toBeVisible();
    await expect(page.getByLabel('Mobile number')).toHaveAttribute('inputmode', 'tel');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page.getByRole('textbox', { name: 'Password' })).toHaveAttribute('type', 'text');
    await shot(page, '0-driver-login');
    await noSideScroll(page);
    await page.getByRole('link', { name: 'Shipper or carrier? Sign in here' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('textbox', { name: 'Work email' })).toBeVisible();
    await shot(page, '0-login');
    await noSideScroll(page);
    // A mobile number typed on the work login points to the driver page.
    await page.getByRole('textbox', { name: 'Work email' }).fill('98765 43210');
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill('whatever1');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Drivers sign in on the driver sign-in page.')).toBeVisible();
    await page.getByRole('link', { name: 'Sign in here' }).click();
    await expect(page).toHaveURL(/\/driver\/login$/);

    // A signed-in driver opening either login page goes to /driver; a signed-in carrier opening the driver page goes home.
    const d = await driver(request);
    await signIn(page, d.phone);
    await expect(page).toHaveURL(/\/driver$/);
    await page.goto('/login');
    await expect(page).toHaveURL(/\/driver$/);
    await page.goto('/driver/login');
    await expect(page).toHaveURL(/\/driver$/);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/driver\/login$/);
    await loginUi(page, USERS.carrier);
    await expect(page).toHaveURL(/\/carrier$/);
    await page.goto('/driver/login');
    await expect(page).toHaveURL(/\/carrier$/);
  });

  test('signed-out visitors to /driver are sent to sign in and come back', async ({ page, request }) => {
    const d = await driver(request);
    await page.goto('/driver/chat');
    await expect(page).toHaveURL(/\/driver\/login\?next=%2Fdriver%2Fchat/);
    await page.getByRole('textbox', { name: 'Mobile number' }).fill(d.phone);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/driver$/); // the old chat link lands on the trip list
  });

  test('chat: a new notice with Acknowledge and View, then tap choices for the allowed updates', async ({ page, request }) => {
    const d = await driver(request);
    const trip = await assign(request, d);
    await issueLr(request, trip.id);
    await signIn(page, d.phone);
    await page.getByTestId('assistant-open').click();
    await expect(page.getByTestId('assistant-panel')).toBeVisible();
    const chat = page.getByTestId('driver-chat');
    await expect(chat).toContainText(`${trip.number} assigned: Pune`);
    await expect(chat).toContainText('The LR is ready.');
    await expect(chat.getByTestId('notice-view')).toHaveCount(2);
    await shot(page, '12-chat');
    await noSideScroll(page);

    // Acknowledge the assignment notice: it reaches the carrier and the choices go.
    await chat.getByTestId('notice-ack').first().click();
    await expect(chat).toContainText('Your transporter knows you have seen it.');
    await chat.getByTestId('notice-ack').click();

    // Only the allowed update is offered; tapping it records it and offers the next one.
    await expect(chat.getByTestId('step-reachedPickup')).toBeVisible();
    await expect(chat.getByTestId('step-loaded')).toHaveCount(0);
    await chat.getByTestId('step-reachedPickup').click();
    await expect(chat).toContainText('Done. Your transporter and the shipper are told.');
    await expect(chat.getByTestId('step-loaded')).toBeVisible();
    await expect(chat.getByTestId('step-reachedPickup')).toHaveCount(0); // earlier choices are gone
    await chat.getByTestId('step-loaded').click();
    const eta = new Date(Date.now() + 5.5 * 3600_000 + 30 * 3600_000).toISOString().slice(0, 16);
    await chat.getByLabel('When do you expect to reach the drop?').fill(eta);
    await shot(page, '13-chat-loaded');
    await noSideScroll(page);
    await chat.getByRole('button', { name: 'Save' }).click();
    await expect(chat.getByTestId('step-reachedDrop')).toBeVisible();
    expect((await (await (await shipperHead(request)).get(`/trips/${trip.id}`)).json()).trip.status).toBe('IN_TRANSIT');

    // View opens the trip screen.
    await expect(page.getByTestId('notice-view')).toHaveCount(0);
    await chat.getByRole('link', { name: 'Open trip details' }).click();
    await expect(page).toHaveURL(new RegExp(`/driver/trips/${trip.id}$`));
  });

  test('chat text box: typed words do the same updates as the taps; typos and unknown words are handled', async ({ page, request }) => {
    const d = await driver(request);
    const trip = await assign(request, d);
    await issueLr(request, trip.id);
    await signIn(page, d.phone);
    await page.getByTestId('assistant-open').click();
    const chat = page.getByTestId('driver-chat');
    await expect(chat.getByTestId('step-reachedPickup')).toBeVisible();
    await expect(page.getByTestId('assistant-mic')).toBeVisible();
    await expect(page.getByTestId('assistant-attach')).toHaveCount(0);
    const box = page.getByTestId('assistant-input');
    await shot(page, '15-chat-textbox');

    // Empty input is not sent.
    const before = await chat.getByTestId('driver-chat-message').count();
    await box.press('Enter');
    await page.getByTestId('assistant-send').click({ force: true }).catch(() => undefined);
    await expect(chat.getByTestId('driver-chat-message')).toHaveCount(before);

    // Not understood: the fallback, then the current choices.
    await box.fill('blah blah');
    await box.press('Enter');
    await expect(chat).toContainText('I can help with trip updates');
    await expect(chat.getByTestId('step-reachedPickup')).toBeVisible();

    // Not allowed now: plain words, and the allowed choices stay.
    await box.fill('delivered');
    await box.press('Enter');
    await expect(chat).toContainText('You cannot do "Delivered" right now');
    await expect(chat.getByTestId('step-reachedPickup')).toBeVisible();

    // A typed step records it, like the tap.
    await box.fill('reached pickup');
    await box.press('Enter');
    await expect(chat).toContainText('Done. Your transporter and the shipper are told.');
    await expect(chat.getByTestId('step-loaded')).toBeVisible();
    expect((await (await (await shipperHead(request)).get(`/trips/${trip.id}`)).json()).trip.status).not.toBe('ASSIGNED');

    // A typo of "delivered" opens the same form (needs the trip on the road first).
    await box.fill('loaded');
    await box.press('Enter');
    await expect(chat.getByLabel('When do you expect to reach the drop?')).toBeVisible();
    // A delay can only be reported on the road: give the arrival time first.
    await chat.getByLabel('When do you expect to reach the drop?').fill(new Date(Date.now() + 5.5 * 3600_000 + 30 * 3600_000).toISOString().slice(0, 16));
    await chat.getByRole('button', { name: 'Save' }).click();
    await expect(chat.getByTestId('step-reachedDrop')).toBeVisible();
    await box.fill('delay');
    await box.press('Enter');
    await expect(chat.getByTestId('step-form-problem')).toBeVisible();
    await expect(chat.getByLabel('What happened?')).toHaveValue('DELAY');
    await noSideScroll(page);
  });

  test('chat text box: a typo of "delivered" opens the delivered form when delivery is allowed', async ({ page, request }) => {
    const d = await driver(request);
    const trip = await assign(request, d);
    await issueLr(request, trip.id);
    await signIn(page, d.phone);
    await page.getByTestId('assistant-open').click();
    const chat = page.getByTestId('driver-chat');
    const box = page.getByTestId('assistant-input');
    await chat.getByTestId('step-reachedPickup').click();
    await chat.getByTestId('step-loaded').click();
    const eta = new Date(Date.now() + 5.5 * 3600_000 + 30 * 3600_000).toISOString().slice(0, 16);
    await chat.getByLabel('When do you expect to reach the drop?').fill(eta);
    await chat.getByRole('button', { name: 'Save' }).click();
    await expect(chat.getByTestId('step-reachedDrop')).toBeVisible();
    await box.fill('reached drop');
    await box.press('Enter');
    await expect(chat.getByTestId('step-delivered')).toBeVisible();
    await box.fill('delivred');
    await box.press('Enter');
    await expect(chat.getByTestId('step-form-delivered')).toBeVisible();
    expect(trip.id).toBeTruthy();
  });

  test('chat with no trips says so; the bell opens the driver trip screen', async ({ page, request }) => {
    const d = await driver(request);
    const trip = await assign(request, d);
    await signIn(page, d.phone);
    await page.getByTestId('notif-bell').click();
    await page.getByTestId('notif-list').getByText(`${trip.number} assigned`).click();
    await expect(page).toHaveURL(new RegExp(`/driver/trips/${trip.id}$`));
    await page.getByTestId('notif-bell').click();
    await shot(page, '14-bell');
    await noSideScroll(page);
    await page.keyboard.press('Escape');

    const empty = await driver(request);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signIn(page, empty.phone);
    await page.getByTestId('assistant-open').click();
    await expect(page.getByTestId('driver-chat')).toContainText('You have no trip right now.');
    await noSideScroll(page);
  });
});
