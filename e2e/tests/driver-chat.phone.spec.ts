import type { APIRequestContext, Page, Route } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, expect, test } from './helpers';
import { JPG, driverPhone, newLink, setDriver } from './driver-chat.helpers';
import { deliveredByCarrier, loadedTrip, readyTrip } from './lr.helpers';
import { refs, shipperHead } from './trips.helpers';

/** The page a driver opens from WhatsApp: 390 px, touch, no login. */

const ENDED = 'This link has ended. Call your transporter for a new one.';
const OFFLINE = 'No connection. Try again.';
const PICKUP_HI = 'पिकअप पर पहुँच गए';

async function makeLink(request: APIRequestContext, make: typeof readyTrip = readyTrip, language = 'en') {
  const anita = await shipperHead(request);
  const vijay = await asUser(request, USERS.carrier);
  const trip = await make(request, anita, await refs(anita));
  if (language !== 'en') setDriver(trip.driver.id, { language });
  const token = await newLink(vijay, trip.id);
  return { anita, vijay, trip, token, phone: driverPhone(request, token) };
}
type Chat = Awaited<ReturnType<typeof makeLink>>;
const atDrop: typeof readyTrip = async (request, client, r) => {
  const trip = await loadedTrip(request, client, r);
  const divya = await asUser(request, USERS.carrierTraffic);
  expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_DROP' })).status()).toBe(200);
  return trip;
};

const btn = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const open = async (page: Page, token: string, first: string) => {
  await page.goto(`/d/${token}`);
  await expect(btn(page, first)).toBeVisible({ timeout: 60_000 });
};
const photoInput = (page: Page) => page.locator('input[type=file]');
const openPhotoStep = async (page: Page, token: string) => {
  await page.goto(`/d/${token}`);
  await photoInput(page).waitFor({ state: 'attached', timeout: 60_000 });
};
const pick = (page: Page, name: string | RegExp) => page.getByRole('radio', { name }).check({ force: true });
const viewOf = async (c: Chat) => (await c.phone.get()).json();
const delaysOf = async (c: Chat) =>
  (await viewOf(c)).timeline.filter((e: { type: string }) => e.type === 'PROBLEM_DELAY').length as number;
const focusPage = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const aPhoto = { name: 'IMG_1.jpg', mimeType: 'image/jpeg', buffer: JPG };

/** Counts the POSTs to a path; the first one is saved by the server but the phone never hears back. */
async function loseFirstReply(page: Page, path: string) {
  const seen = { posts: 0 };
  await page.route(`**/driver-chat${path}`, async (r: Route) => {
    if (r.request().method() !== 'POST') return r.continue();
    if (++seen.posts > 1) return r.continue();
    await r.fetch();
    await r.abort();
  });
  return seen;
}

/** Nothing sticks out sideways or is cut off, and every visible button is big enough for a thumb. */
async function checkLayout(page: Page, where: string) {
  const found = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const shown = (e: Element) => e.getClientRects().length > 0 && !e.closest('.sr-only');
    const all = Array.from(document.querySelectorAll('main *, header *')).filter(shown);
    return {
      scroll: document.documentElement.scrollWidth - vw,
      wide: all.filter((e) => e.getBoundingClientRect().right > vw + 1).map((e) => e.outerHTML.slice(0, 160)),
      cut: all
        .filter((e) => e.matches('button, a, p, h1, h2, label, span') && e.clientWidth > 0)
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.outerHTML.slice(0, 160)),
      small: Array.from(document.querySelectorAll('button, a, header select, main select'))
        .filter(shown)
        .filter((e) => e.getBoundingClientRect().height < 48)
        .map((e) => `${e.textContent} ${e.getBoundingClientRect().height}`),
    };
  });
  expect(found, where).toEqual({ scroll: 0, wide: [], cut: [], small: [] });
}

test.use({ allowedConsole: /status of 4(10|29)|status of 500|net::ERR_/ });

test.describe('Driver page: the trip through the buttons', () => {
  test('the whole trip ends with "All done. Thank you."', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    const carrier = USERS.carrier.company;
    const notice = `Your trip updates, LR photo and location (when you share it) go to ${carrier} and the shipper to track this delivery, and are kept with the shipment record. For questions about your data, contact ${carrier}.`;
    await expect(page.getByText(notice)).toBeVisible();
    await expect(page.getByText(c.trip.number)).toBeVisible();
    const calls = page.getByRole('link', { name: /^Call/ });
    expect(await calls.count()).toBeGreaterThan(0);
    for (const a of await calls.all()) expect(await a.getAttribute('href')).toMatch(/^tel:\+?\d{10,}$/);
    expect(await page.locator('meta[name=robots]').getAttribute('content')).toContain('noindex');
    expect(await page.locator('meta[name=referrer]').getAttribute('content')).toBe('no-referrer');

    await btn(page, 'Reached pickup').click();
    await btn(page, 'Loaded').click(); // no arrival chosen yet
    await expect(page.getByText('Choose the day and time.')).toBeVisible();
    await pick(page, /^Tomorrow/);
    await page.getByLabel('Time', { exact: true }).selectOption({ label: '6 pm' });
    await btn(page, 'Loaded').click();
    await btn(page, 'Reached drop').click();

    await page.getByLabel('Good pieces').fill('218');
    await btn(page, 'Send quantity').click();
    await expect(page.getByText('Enter a number. If there are none, enter 0.')).toBeVisible();
    await page.getByLabel('Damaged or short').fill('2');
    await page.getByLabel(/^Remarks/).fill('Two wet');
    await btn(page, 'Send quantity').click();

    await expect(photoInput(page)).toHaveAttribute('accept', 'image/*,application/pdf');
    await photoInput(page).setInputFiles(aPhoto);
    await btn(page, 'Send photo').click();
    await expect(page.getByText('All done. Thank you.')).toBeVisible();
    for (const secret of [c.trip.number, USERS.carrier.company, 'Hyderabad', 'Pune', c.trip.driver.name])
      await expect(page.getByText(secret)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('All done. Thank you.')).toBeVisible();

    const t = (await (await c.anita.get(`/trips/${c.trip.id}`)).json()).trip;
    expect(t).toMatchObject({ status: 'DELIVERED', delivery: { goodQty: 218, damagedQty: 2, remarks: 'Two wet' } });
  });

  test('the carrier records a step: coming back to the page shows the next one', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    const divya = await asUser(request, USERS.carrierTraffic);
    await divya.post(`/carrier/loads/${c.trip.id}/events`, { type: 'REACHED_PICKUP' });
    await focusPage(page);
    await expect(btn(page, 'Loaded')).toBeVisible();
  });

  test('a refresh that began before a tap cannot bring the old step back', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    let release = () => {};
    const held = new Promise<void>((ok) => (release = ok));
    let reads = 0;
    let late: Promise<unknown> | undefined;
    await page.route('**/api/driver-chat', async (r) => {
      if (r.request().method() !== 'GET' || reads++ > 0) return r.continue();
      const answer = await r.fetch();
      late = page.waitForResponse((res) => res.request() === r.request());
      await held;
      await r.fulfill({ response: answer });
    });
    await focusPage(page);
    await expect.poll(() => !!late).toBe(true);
    await btn(page, 'Reached pickup').click();
    await expect(btn(page, 'Loaded')).toBeVisible();
    release();
    await late;
    await page.waitForTimeout(300); // let the page take the late answer in
    await expect(btn(page, 'Loaded')).toBeVisible();
  });

  test('View LR opens the LR, fetched with the link header', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    const [tab, req] = await Promise.all([
      page.waitForEvent('popup'),
      page.waitForRequest((r) => r.url().endsWith('/driver-chat/lr') && r.method() === 'GET'),
      btn(page, 'View LR').click(),
    ]);
    expect(req.headers()['x-driver-link']).toBe(c.token);
    await expect(tab.getByText(c.trip.lrNumber)).toBeVisible();
    expect(tab.url()).toMatch(/^blob:/);
  });
});

test.describe('Driver page: language', () => {
  test('opens in the language of the driver; a switch is remembered on this phone', async ({ page, request }) => {
    const c = await makeLink(request, readyTrip, 'hi');
    await open(page, c.token, PICKUP_HI);
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await page.locator('header select').selectOption('en');
    await expect(btn(page, 'Reached pickup')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.reload();
    await expect(btn(page, 'Reached pickup')).toBeVisible();
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(stored).not.toContain(c.token.slice(0, 12));

    // Remembered for this link only.
    const other = await makeLink(request, readyTrip, 'hi');
    await open(page, other.token, PICKUP_HI);
  });

  test('works when the phone does not allow storage', async ({ page, request }) => {
    const c = await makeLink(request);
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    });
    await open(page, c.token, 'Reached pickup');
    await page.locator('header select').selectOption('hi');
    await btn(page, PICKUP_HI).click();
    await expect(btn(page, 'माल लोड हो गया')).toBeVisible();
  });

  test('messages from the server are shown in the language of the driver', async ({ page, request }) => {
    const c = await makeLink(request, readyTrip, 'hi');
    await open(page, c.token, PICKUP_HI);
    await page.route('**/driver-chat/events', (r) =>
      r.request().method() !== 'POST'
        ? r.continue()
        : r.fulfill({
            status: 429,
            headers: { 'Access-Control-Allow-Origin': '*' },
            json: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Wait a minute and try again.' } },
          }),
    );
    await btn(page, PICKUP_HI).click();
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('एक मिनट रुकें, फिर कोशिश करें।');
  });
});

test.describe('Driver page: location', () => {
  test('granted: the coordinates are recorded', async ({ page, context, request }) => {
    const c = await makeLink(request, loadedTrip);
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 12.9716, longitude: 77.5946 });
    await open(page, c.token, 'Share location');
    await btn(page, 'Share location').click();
    await expect(page.getByText('Location shared')).toBeVisible();
    expect((await viewOf(c)).timeline.at(-1)).toMatchObject({ type: 'LOCATION', location: '12.97160, 77.59460' });
  });

  test('refused: the place name can be typed', async ({ page, request }) => {
    const c = await makeLink(request, loadedTrip);
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (_ok, fail) =>
        fail?.({ code: 1, message: 'denied' } as GeolocationPositionError);
    });
    await open(page, c.token, 'Share location');
    await btn(page, 'Share location').click();
    const box = page.getByLabel('Place name');
    await expect(box).toBeVisible();
    await btn(page, 'Send').click();
    await expect(page.getByText('Type the place name.', { exact: true })).toBeVisible();
    await box.fill('Solapur toll plaza');
    await btn(page, 'Send').click();
    await expect(page.getByText('Solapur toll plaza')).toBeVisible();
    expect((await viewOf(c)).timeline.at(-1)).toMatchObject({ type: 'LOCATION', location: 'Solapur toll plaza' });
    await expect(btn(page, 'Reached drop')).toBeVisible();
  });
});

test.describe('Driver page: weak connection', () => {
  test('a saved tap whose reply is lost: tapping again shows the next step', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    const seen = await loseFirstReply(page, '/events');
    await btn(page, 'Reached pickup').click();
    await expect(page.getByText(OFFLINE)).toBeVisible();
    await btn(page, 'Reached pickup').click();
    await expect(btn(page, 'Loaded')).toBeVisible();
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    expect(seen.posts).toBe(1);
  });

  test('offline: the message shows, the button stays, and it works once back', async ({ page, context, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    await context.setOffline(true);
    await btn(page, 'Reached pickup').click();
    await expect(page.getByText(OFFLINE)).toBeVisible();
    await expect(btn(page, 'Reached pickup')).toBeEnabled();
    await context.setOffline(false);
    await btn(page, 'Reached pickup').click();
    await expect(btn(page, 'Loaded')).toBeVisible();
    await expect(page.getByText(OFFLINE)).toHaveCount(0);
  });

  const reportDelay = async (page: Page, text: string) => {
    await btn(page, 'Report a problem').click();
    await pick(page, 'Delay');
    await page.getByLabel('What happened?').fill(text);
    await btn(page, 'Send problem').click();
  };

  test('a saved delay whose reply is lost is not sent twice; a later delay is sent', async ({ page, request }) => {
    const c = await makeLink(request, loadedTrip);
    await open(page, c.token, 'Reached drop');
    const seen = await loseFirstReply(page, '/problems');
    await reportDelay(page, 'Traffic jam');
    await expect(page.getByText(OFFLINE)).toBeVisible();
    await expect(page.getByLabel('What happened?')).toHaveValue('Traffic jam');
    await btn(page, 'Send problem').click();
    await expect(page.getByText('Delay reported')).toHaveCount(1);
    await expect(btn(page, 'Reached drop')).toBeVisible();
    expect(seen.posts).toBe(1);

    await reportDelay(page, 'Second jam');
    await expect(page.getByText('Delay reported')).toHaveCount(2);
    expect(seen.posts).toBe(2);
    expect(await delaysOf(c)).toBe(2);
  });

  test('a saved delay whose reply is lost: coming back to the page shows it as sent', async ({ page, request }) => {
    const c = await makeLink(request, loadedTrip);
    await open(page, c.token, 'Reached drop');
    const seen = await loseFirstReply(page, '/problems');
    await reportDelay(page, 'Traffic jam');
    await expect(page.getByText(OFFLINE)).toBeVisible();
    await focusPage(page);
    await expect(page.getByText('Delay reported')).toHaveCount(1);
    await expect(btn(page, 'Reached drop')).toBeVisible(); // the form is gone, so it cannot be sent again by mistake
    await expect(page.getByText(OFFLINE)).toHaveCount(0);
    expect(seen.posts).toBe(1);
  });

  test('a delay that never reached the server is sent on the retry', async ({ page, request }) => {
    const c = await makeLink(request, loadedTrip);
    await open(page, c.token, 'Reached drop');
    let lost = false;
    await page.route('**/driver-chat/problems', (r) => {
      if (lost) return r.continue();
      lost = true;
      return r.abort();
    });
    await reportDelay(page, 'Road closed');
    await expect(page.getByText(OFFLINE)).toBeVisible();
    await Promise.all([page.waitForResponse((r) => r.url().endsWith('/driver-chat')), focusPage(page)]);
    await expect(page.getByLabel('What happened?')).toHaveValue('Road closed'); // a refresh keeps the text
    await btn(page, 'Send problem').click();
    await expect(page.getByText('Delay reported')).toHaveCount(1);
    expect(await delaysOf(c)).toBe(1);
  });

  test('a saved POD whose reply is lost shows the done message, not an ended link', async ({ page, request }) => {
    const c = await makeLink(request, deliveredByCarrier);
    await openPhotoStep(page, c.token);
    const seen = await loseFirstReply(page, '/pod');
    await photoInput(page).setInputFiles(aPhoto);
    await btn(page, 'Send photo').click();
    await expect(page.getByText(OFFLINE)).toBeVisible();
    await btn(page, 'Send photo').click();
    await expect(page.getByText('All done. Thank you.')).toBeVisible();
    expect(seen.posts).toBe(1);
  });

  test('the POD came in from elsewhere (the tap gets 410): done, not ended', async ({ page, request }) => {
    const c = await makeLink(request, deliveredByCarrier);
    await openPhotoStep(page, c.token);
    await photoInput(page).setInputFiles(aPhoto);
    expect((await c.phone.pod(aPhoto)).status()).toBe(200);
    await btn(page, 'Send photo').click();
    await expect(page.getByText('All done. Thank you.')).toBeVisible();
  });

  test('quantity already entered by the carrier (409): the photo step shows', async ({ page, request }) => {
    const c = await makeLink(request, atDrop);
    await open(page, c.token, 'Send quantity');
    await c.vijay.post(`/carrier/loads/${c.trip.id}/delivered`, { goodQty: 220, damagedQty: 0 });
    await page.getByLabel('Good pieces').fill('1');
    await page.getByLabel('Damaged or short').fill('1');
    await btn(page, 'Send quantity').click();
    await expect(page.getByText(/photo of the signed LR/)).toBeVisible();
  });

  test('the first load fails: Try again opens the trip', async ({ page, request }) => {
    const c = await makeLink(request);
    let down = true;
    await page.route('**/api/driver-chat', (r) => (down ? r.abort() : r.continue()));
    await page.goto(`/d/${c.token}`);
    await expect(page.getByText(OFFLINE)).toBeVisible({ timeout: 60_000 });
    down = false;
    await btn(page, 'Try again').click();
    await expect(btn(page, 'Reached pickup')).toBeVisible();
  });
});

test.describe('Driver page: problems and waiting', () => {
  test('a breakdown: the page asks the driver to wait, with no step buttons', async ({ page, request }) => {
    const c = await makeLink(request, loadedTrip);
    await open(page, c.token, 'Reached drop');
    await btn(page, 'Report a problem').click();
    await btn(page, 'Send problem').click();
    await expect(page.getByText('Choose the problem.')).toBeVisible();
    await pick(page, 'Breakdown');
    await btn(page, 'Send problem').click();
    await expect(page.getByText('Write what happened.')).toBeVisible();
    await page.getByLabel('What happened?').fill('Axle broken');
    await btn(page, 'Send problem').click();
    await expect(page.getByText('Breakdown reported')).toBeVisible();
    await expect(page.getByText(`Please wait. ${USERS.carrier.company} is working on it.`)).toBeVisible();
    for (const name of ['Reached drop', 'Share location', 'Report a problem', 'Loaded'])
      await expect(btn(page, name)).toHaveCount(0);
    await expect(page.getByText(/All done|finished/)).toHaveCount(0);
  });
});

test.describe('Driver page: the link', () => {
  test('a cancelled link shows the ended message and no trip details', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    expect((await c.vijay.delete(`/carrier/loads/${c.trip.id}/driver-link`)).status()).toBe(204);
    await btn(page, 'Reached pickup').click(); // a tap finds out, and so does a fresh open
    for (const again of [false, true]) {
      if (again) await page.reload();
      await expect(page.getByText(ENDED)).toBeVisible();
      for (const secret of [c.trip.number, USERS.carrier.company, 'Hyderabad', 'Pune', c.trip.driver.name])
        await expect(page.getByText(secret)).toHaveCount(0);
      await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
    }
    await page.goto('/d/not-a-real-link');
    await expect(page.getByText(ENDED)).toBeVisible();
  });

  test('no session, app shell or assistant, even in a browser that is signed in', async ({ page, request }) => {
    const c = await makeLink(request);
    const calls: { url: string; auth?: string; link?: string }[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith(API_URL) || r.method() === 'OPTIONS') return;
      const h = r.headers();
      calls.push({ url: r.url().slice(API_URL.length), auth: h.authorization, link: h['x-driver-link'] });
    });
    await page.addInitScript(() => localStorage.setItem('dtms.token', 'a-signed-in-session'));
    await open(page, c.token, 'Reached pickup');
    await btn(page, 'Reached pickup').click();
    await expect(btn(page, 'Loaded')).toBeVisible();
    expect(calls.length).toBeGreaterThan(1);
    for (const r of calls) {
      expect(r.url).toMatch(/^\/driver-chat/);
      expect(r.url).not.toContain(c.token);
      expect(r.auth).toBeUndefined();
      expect(r.link).toBe(c.token);
    }
    expect(await page.evaluate(() => localStorage.getItem('dtms.token'))).toBe('a-signed-in-session');
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(page.getByTestId('notif-bell')).toHaveCount(0);
    await expect(btn(page, /assistant/i)).toHaveCount(0);
  });
});

test.describe('Driver page: India time on a phone set to another zone', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('the arrival chosen is that time in India, and times are shown in India time', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    await btn(page, 'Reached pickup').click();
    await pick(page, /^Tomorrow/);
    await page.getByLabel('Time', { exact: true }).selectOption({ label: '6 am' });
    await btn(page, 'Loaded').click();
    await expect(btn(page, 'Reached drop')).toBeVisible();
    const view = await viewOf(c);
    const tomorrow = new Date(Date.now() + 5.5 * 3600_000 + 86400_000).toISOString().slice(0, 10);
    expect(view.eta).toBe(new Date(`${tomorrow}T06:00:00+05:30`).toISOString());
    const at = new Date(view.timeline[0].at)
      .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
      .split(/\s/);
    await expect(page.getByRole('listitem').filter({ hasText: 'Reached pickup' })).toContainText(
      new RegExp(`${at[0]}\\s${at[1]}`, 'i'),
    );
  });
});

test.describe('Driver page: POD photo', () => {
  test('a photo over 5 MB is made smaller before it is sent', async ({ page, request }) => {
    const c = await makeLink(request, deliveredByCarrier);
    await openPhotoStep(page, c.token);
    // Noise does not compress: a 3000 px photo of it is well over 5 MB.
    const size = await page.evaluate(async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 3000, height: 2400 });
      const g = canvas.getContext('2d')!;
      const d = g.createImageData(3000, 2400);
      for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
      g.putImageData(d, 0, 0);
      const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), 'image/jpeg', 0.95));
      const data = new DataTransfer();
      data.items.add(new File([blob], 'big.jpg', { type: 'image/jpeg' }));
      const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
      input.files = data.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return blob.size;
    });
    expect(size).toBeGreaterThan(5 * 1024 * 1024);
    await btn(page, 'Send photo').click();
    await expect(page.getByText('All done. Thank you.')).toBeVisible({ timeout: 60_000 });
    const file = await c.vijay.get(`/carrier/loads/${c.trip.id}/pod/photo`);
    expect(file.headers()['content-type']).toBe('image/jpeg');
    const saved = await file.body();
    expect(saved.length).toBeLessThan(5 * 1024 * 1024);
    const width = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/jpeg;base64,${b64}`;
      await img.decode();
      return img.naturalWidth;
    }, saved.toString('base64'));
    expect(width).toBe(2000);
  });

  test('a file that is not a photo, and a PDF over 5 MB, are refused in plain words', async ({ page, request }) => {
    const c = await makeLink(request, deliveredByCarrier);
    await openPhotoStep(page, c.token);
    await photoInput(page).setInputFiles({ ...aPhoto, buffer: Buffer.from('not a photo') });
    await btn(page, 'Send photo').click();
    await expect(page.getByText('Use a photo or a PDF.')).toBeVisible();
    const buffer = Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(6 * 1024 * 1024)]);
    await photoInput(page).setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer });
    await btn(page, 'Send photo').click();
    await expect(page.getByText('This file is too big. Take a new photo.')).toBeVisible();
  });
});

test.describe('Driver page: fits small phones in every language', () => {
  test('no sideways scroll, cut text or small buttons at 390 and 320 px', async ({ page, request }) => {
    test.setTimeout(300_000);
    const language = page.locator('header select');
    const each = async (where: string) => {
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 700 });
        for (const l of ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'mr']) {
          await language.selectOption(l);
          await expect(page.locator('html')).toHaveAttribute('lang', l);
          await checkLayout(page, `${where} ${l} ${width}`);
        }
      }
      await language.selectOption('en');
    };
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    await each('pickup');
    await btn(page, 'Reached pickup').click();
    await btn(page, 'Loaded').click();
    await each('loaded, with an error');
    await pick(page, /^Tomorrow/);
    await page.getByLabel('Time', { exact: true }).selectOption({ label: '6 pm' });
    await btn(page, 'Loaded').click();
    await expect(btn(page, 'Reached drop')).toBeVisible();
    await each('on the road');
    await btn(page, 'Report a problem').click();
    await btn(page, 'Send problem').click();
    await each('problem');
    await btn(page, 'Back').click();
    await btn(page, 'Reached drop').click();
    await btn(page, 'Send quantity').click();
    await each('quantity');
    await page.getByLabel('Good pieces').fill('220');
    await page.getByLabel('Damaged or short').fill('0');
    await btn(page, 'Send quantity').click();
    await photoInput(page).setInputFiles({ ...aPhoto, name: 'a-very-long-file-name-from-the-camera-20261218.jpg' });
    await expect(btn(page, 'Send photo')).toBeVisible();
    await each('photo');
    await btn(page, 'Send photo').click();
    await expect(page.getByText('All done. Thank you.')).toBeVisible();
    await each('done');
    await page.goto('/d/not-a-real-link');
    await expect(page.getByText(ENDED)).toBeVisible();
    await each('ended');

    const stuck = await makeLink(request, loadedTrip);
    await stuck.phone.post('/problems', { kind: 'BREAKDOWN', description: 'Axle' });
    await page.goto(`/d/${stuck.token}`);
    await expect(page.getByText(/Please wait/)).toBeVisible();
    await each('waiting');
  });
});

test.describe('Driver page: polish', () => {
  // The LR tests make the browser report what it blocked: that is the protection working.
  test.use({
    allowedConsole:
      /status of 4(10|29)|status of 500|net::ERR_|Blocked script execution in 'about:srcdoc'|violates the following Content Security Policy/,
  });
  const evil =
    '<!doctype html><html><head><title>LR</title></head><body><p>LR KR-000123</p>' +
    "<script>try{parent.document.title='ran'}catch(e){};document.title='ran'</script>" +
    '<img src="x" onerror="document.title=\'ran\'"></body></html>';
  const fakeLr = (page: Page) =>
    page.route('**/driver-chat/lr', (r) =>
      r.request().method() !== 'GET'
        ? r.continue()
        : r.fulfill({ status: 200, contentType: 'text/html', headers: { 'Access-Control-Allow-Origin': '*' }, body: evil }),
    );

  test('a script in the LR does not run in the new tab', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    await fakeLr(page);
    const [tab] = await Promise.all([page.waitForEvent('popup'), btn(page, 'View LR').click()]);
    await expect(tab.getByText('LR KR-000123')).toBeVisible();
    await tab.waitForTimeout(500);
    expect(await tab.title()).toBe('LR');
  });

  test('a blocked tab: the LR shows inside the page, scripts off, and the chat stays', async ({ page, request }) => {
    const c = await makeLink(request);
    await page.addInitScript(() => {
      window.open = () => null;
    });
    await open(page, c.token, 'Reached pickup');
    await fakeLr(page);
    const title = await page.title();
    await btn(page, 'View LR').click();
    await expect(page.frameLocator('iframe[title="View LR"]').getByText('LR KR-000123')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.title()).toBe(title);
    expect(page.url()).toContain(`/d/${c.token}`);
    await btn(page, 'Back').click();
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(btn(page, 'Reached pickup')).toBeVisible();
  });

  test('dates and times read the way each language says them', async ({ page, request }) => {
    const c = await makeLink(request, loadedTrip);
    await open(page, c.token, 'Reached drop');
    const eta = (await viewOf(c)).eta as string;
    const main = page.getByRole('main');
    await expect(main).toContainText(new Date(eta).toLocaleDateString('en-IN', { month: 'long', timeZone: 'Asia/Kolkata' }));
    for (const l of ['hi', 'mr', 'ta', 'te', 'kn', 'ml']) {
      await page.locator('header select').selectOption(l);
      const month = new Date(eta).toLocaleDateString(`${l}-IN`, { month: 'long', timeZone: 'Asia/Kolkata' });
      await expect(main, l).toContainText(month);
      expect(await main.innerText(), l).not.toMatch(/\d\s?(am|pm)\b/i);
    }
  });

  test('the arrival hours have one label per part of the night', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    await btn(page, 'Reached pickup').click();
    await pick(page, /^Tomorrow/);
    const groups = await page.locator('#driver-hour optgroup').evaluateAll((g) => g.map((x) => x.getAttribute('label')));
    expect(groups).toEqual(['Late night', 'Morning', 'Afternoon', 'Evening', 'Night']);
  });

  test('a photo the phone cannot read is refused as the wrong kind of file', async ({ page, request }) => {
    const c = await makeLink(request, deliveredByCarrier);
    await openPhotoStep(page, c.token);
    await photoInput(page).setInputFiles({ name: 'odd.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(6 * 1024 * 1024, 7) });
    await btn(page, 'Send photo').click();
    await expect(page.getByText('Use a photo or a PDF.')).toBeVisible();
    await expect(page.getByText('This file is too big. Take a new photo.')).toHaveCount(0);
  });

  test('after a tap, focus is on the next question, which names its card', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    await btn(page, 'Reached pickup').click();
    const ask = 'Tap when the truck is loaded.';
    await expect(page.getByRole('region', { name: ask })).toBeVisible();
    await expect(page.getByRole('heading', { name: ask })).toBeFocused();
    const ring = await page.getByRole('heading', { name: ask }).evaluate((e) => getComputedStyle(e).outlineStyle);
    expect(ring).not.toBe('none');
  });

  test('a fast double tap sends one request', async ({ page, request }) => {
    const c = await makeLink(request);
    await open(page, c.token, 'Reached pickup');
    let posts = 0;
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/driver-chat/events')) posts++;
    });
    await btn(page, 'Reached pickup').evaluate((b: HTMLElement) => {
      b.click();
      b.click();
    });
    await expect(btn(page, 'Loaded')).toBeVisible();
    await page.waitForTimeout(500);
    expect(posts).toBe(1);
  });

  for (const [code, what] of [
    [3, 'times out'],
    [2, 'is unavailable'],
  ] as const) {
    test(`location ${what}: the place-name box opens`, async ({ page, request }) => {
      const c = await makeLink(request, loadedTrip);
      await page.addInitScript((n) => {
        navigator.geolocation.getCurrentPosition = (_ok, fail) =>
          fail?.({ code: n, message: 'no fix' } as GeolocationPositionError);
      }, code);
      await open(page, c.token, 'Share location');
      await btn(page, 'Share location').click();
      await expect(page.getByLabel('Place name')).toBeVisible();
    });
  }
});
