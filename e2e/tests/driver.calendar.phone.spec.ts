import { type APIRequestContext, type Page } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, expect, test } from './helpers';
import { awardedTrip, refs, setPolicy, shipperHead } from './trips.helpers';
import { freshFleet } from './lr.helpers';

// The driver's Leave page month calendar on a 360 px phone.
test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

const PASSWORD = 'Driver@1234';
type Cal = { month: string; trips: { id: string; number: string; from: string; to: string }[]; leaves: { status: string; from: string; to: string }[] };

const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const monthPlus = (by: number) => {
  const [y, m] = istToday().slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const daysIn = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();

/** A fresh Kaveri driver with a password set through the API. */
async function driver(request: APIRequestContext) {
  const vijay = await asUser(request, USERS.carrier);
  const f = await freshFleet(request);
  const inv = await vijay.post(`/carrier/drivers/${f.driver.id}/invite`);
  expect(inv.status(), await inv.text()).toBe(201);
  const { invitePath, phone } = await inv.json();
  expect((await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: PASSWORD } })).status()).toBe(200);
  const res = await request.post(`${API_URL}/auth/login`, { data: { phone, password: PASSWORD } });
  const headers = { Authorization: `Bearer ${(await res.json()).token}` };
  return {
    ...f,
    phone: phone as string,
    get: (p: string) => request.get(`${API_URL}${p}`, { headers }),
    post: (p: string, data?: unknown) => request.post(`${API_URL}${p}`, { headers, data }),
  };
}

async function signIn(page: Page, phone: string) {
  await page.goto('/driver/login');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(phone);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/driver$/);
}

const day = (page: Page, iso: string) => page.locator(`[data-testid="cal-day"][data-date="${iso}"]`);
const noSideScroll = async (page: Page) => {
  const w = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(w.s, `page is ${w.s}px wide in a ${w.c}px window`).toBeLessThanOrEqual(w.c);
};

test.describe('Driver leave calendar (phone, 360 px)', () => {
  test('trip band, leave, asked, cancelled, summary, navigation and free-day shortcut', async ({ page, request }) => {
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const d = await driver(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: d.truck.id, driverId: d.driver.id })).status()).toBe(200);

    // Leave two months ahead, clear of the trip: approved 10-11, asked 14, cancelled 24.
    const far = monthPlus(2);
    const L = (n: number) => `${far}-${String(n).padStart(2, '0')}`;
    const mk = async (from: string, to: string, reason: string) => {
      const r = await d.post('/driver/leaves', { from, to, reason });
      expect(r.status(), await r.text()).toBe(201);
    };
    await mk(L(10), L(11), 'Wedding in village');
    await mk(L(14), L(14), 'Temple visit');
    await mk(L(24), L(24), 'Cancelled plan');
    const list = (await (await d.get('/driver/leaves')).json()).leaves as { id: string; from: string; reason: string }[];
    const idOf = (from: string) => list.find((l) => l.from === from)!.id;
    const ok = await vijay.post(`/carrier/leaves/${idOf(L(10))}/decide`, { approve: true });
    expect(ok.status(), await ok.text()).toBe(200);
    expect((await d.post(`/driver/leaves/${idOf(L(24))}/cancel`)).status()).toBe(200);

    // What the trip covers, as the API reports it.
    const tripMonth = ((await (await d.get(`/driver/trips/${trip.id}`)).json()).trip.pickupDate as string).slice(0, 7);
    const cal = (await (await d.get(`/driver/calendar?month=${tripMonth}`)).json()) as Cal;
    const t = cal.trips.find((x) => x.id === trip.id)!;
    expect(t).toBeTruthy();

    await signIn(page, d.phone);
    await page.goto('/driver/leave');
    await expect(page.getByTestId('driver-calendar')).toBeVisible();
    await expect(page.getByTestId('cal-title')).toHaveText(new Date(`${istToday().slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
    await noSideScroll(page);

    // Today is marked.
    await expect(page.locator(`[data-testid="cal-day"][data-date="${istToday()}"]`)).toHaveAttribute('aria-current', 'date');

    // Go to the trip's month if it is not this one, then check band days and the summary against the API.
    const here = istToday().slice(0, 7);
    const hops = (Number(tripMonth.slice(0, 4)) - Number(here.slice(0, 4))) * 12 + Number(tripMonth.slice(5)) - Number(here.slice(5));
    for (let i = 0; i < hops; i++) await page.getByTestId('cal-next').click();
    const n = daysIn(tripMonth);
    const busy: string[] = [];
    for (let i = 1; i <= n; i++) {
      const iso = `${tripMonth}-${String(i).padStart(2, '0')}`;
      if (cal.trips.some((x) => x.from <= iso && x.to >= iso)) busy.push(iso);
    }
    expect(busy.length).toBeGreaterThan(0);
    await expect(page.locator('[data-testid="cal-day"][data-status="BUSY"]')).toHaveCount(busy.length);
    for (const iso of busy) await expect(day(page, iso)).toHaveAttribute('data-status', 'BUSY');
    await expect(page.getByTestId('cal-summary')).toHaveText(new RegExp(`^${busy.length} days? on trips · 0 on leave · ${n - busy.length} free$`));

    // Tap a trip day: its trip and the Open trip link.
    await day(page, t.from).click();
    await expect(page.getByTestId('cal-detail')).toContainText(trip.number);
    await page.getByTestId('cal-trip').first().click();
    await expect(page).toHaveURL(new RegExp(`/driver/trips/${trip.id}$`));
    await page.goto('/driver/leave');

    // Two months ahead: leave, asked, cancelled absent.
    await page.getByTestId('cal-next').click();
    await page.getByTestId('cal-next').click();
    await expect(page.getByTestId('cal-title')).toContainText(new Date(`${far}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
    await expect(day(page, L(10))).toHaveAttribute('data-status', 'LEAVE');
    await expect(day(page, L(11))).toHaveAttribute('data-status', 'LEAVE');
    await expect(day(page, L(14))).toHaveAttribute('data-status', 'REQUESTED');
    await expect(day(page, L(14))).toContainText('Asked');
    await expect(day(page, L(10))).toContainText('Leave');
    await expect(day(page, L(24))).toHaveAttribute('data-status', 'FREE');
    await expect(page.getByTestId('cal-summary')).toHaveText(new RegExp(`^0 days on trips · 2 on leave · ${daysIn(far) - 2} free$`));
    await noSideScroll(page);

    // A leave day opens its details; a pending one too.
    await day(page, L(10)).click();
    await expect(page.getByTestId('cal-leave')).toContainText('Wedding in village');
    await day(page, L(14)).click();
    await expect(page.getByTestId('cal-leave')).toContainText('Temple visit');

    // The list: cancelled leave is not under Upcoming.
    const upcoming = page.getByTestId('leave-upcoming').getByTestId('leave-row');
    await expect(upcoming).toHaveCount(2);
    await expect(page.getByTestId('leave-upcoming')).not.toContainText(/cancelled/i);

    // Previous month goes back, next returns.
    await page.getByTestId('cal-prev').click();
    await expect(page.getByTestId('cal-title')).toContainText(new Date(`${monthPlus(1)}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
    await page.getByTestId('cal-next').click();

    // A free day offers the shortcut and opens the form with that date.
    await day(page, L(5)).click();
    await page.getByTestId('cal-ask-leave').click();
    const form = page.getByTestId('leave-form');
    await expect(form).toBeVisible();
    await expect(form.getByLabel('First day')).toHaveValue(L(5));
    await expect(form.getByLabel('Last day')).toHaveValue(L(5));

  });

  test('a driver never sees another driver\'s trip on the calendar', async ({ page, request }) => {
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const d1 = await driver(request);
    const d2 = await driver(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: d1.truck.id, driverId: d1.driver.id })).status()).toBe(200);
    const pickup = ((await (await d1.get(`/driver/trips/${trip.id}`)).json()).trip.pickupDate as string).slice(0, 10);

    await signIn(page, d2.phone);
    await page.goto('/driver/leave');
    const hops = (Number(pickup.slice(0, 4)) - Number(istToday().slice(0, 4))) * 12 + Number(pickup.slice(5, 7)) - Number(istToday().slice(5, 7));
    for (let i = 0; i < hops; i++) await page.getByTestId('cal-next').click();
    await expect(page.getByTestId('cal-summary')).toHaveText(/^0 days on trips · 0 on leave · \d+ free$/);
    await expect(page.locator('[data-testid="cal-day"][data-status="BUSY"]')).toHaveCount(0);
    await day(page, pickup).click();
    await expect(page.getByTestId('cal-detail')).not.toContainText(trip.number);
    await expect(page.getByTestId('cal-trip')).toHaveCount(0);
  });
});
