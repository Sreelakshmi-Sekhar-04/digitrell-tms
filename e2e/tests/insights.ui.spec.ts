import { USERS, asUser, expect, loginUi, test } from './helpers';
import { book, carrierAccepts, integration, ownLane, refs, reportAt, setPolicy, tomorrow } from './trips.helpers';
import { freshShipper, setUpShipper } from './home.helpers';

test.describe('Home dashboard', () => {
  test('first-time shipper sees the setup checklist with what is done', async ({ page, request }) => {
    // A company of its own: other specs give the seeded companies shipments.
    await loginUi(page, await setUpShipper(request));
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Nila/ })).toBeVisible();
    await expect(page.getByText(/^Welcome, .+\. Finish setup, then book a shipment\.$/)).toBeVisible();
    const setup = page.getByRole('heading', { name: 'Set up in five steps' }).locator('..');
    await expect(setup.getByText('Done')).toHaveCount(3); // addresses, lanes, carriers
    await setup.getByRole('link', { name: 'Check limits' }).click();
    await expect(page).toHaveURL(/\/policies$/);
  });

  test('decisions can be approved from Home; the live tiles and exceptions are shown', async ({ page, request }) => {
    // A company of its own: Home lists only the most urgent rows, so other specs' shipments would hide these approvals.
    const { user } = freshShipper();
    const head = await asUser(request, user);
    await setPolicy(head);
    const own = await ownLane(head);
    // Seven decisions: delivered trips whose invoices wait for approval (Home shows five, so "View all" is still there after one is approved).
    for (let i = 0; i < 7; i++) {
      const res = await head.post('/bookings', { ...own.booking, pickupDate: tomorrow(), reportingAt: reportAt() });
      expect(res.status(), await res.text()).toBe(201);
      const trip = (await res.json()).trip as { number: string };
      expect((await carrierAccepts(request, trip.number, own.carriers[0].id)).status()).toBe(200);
      expect((await integration.truck(request, trip.number)).status()).toBe(200);
      await integration.event(request, trip.number, 'LOADED', { eta: new Date(Date.now() + 86400_000).toISOString() });
      expect((await integration.delivered(request, trip.number)).status()).toBe(200);
      await integration.pod(request, trip.number);
      expect((await integration.invoice(request, trip.number, { number: `INV-H${i}-${Date.now() % 100000}`, freight: own.rates[0] })).ok()).toBe(true);
    }
    await loginUi(page, user);
    await expect(page.getByText(/items? (is|are) waiting for you to act\./)).toBeVisible();
    const today = page.getByRole('group', { name: 'Today' });
    for (const tile of ['Quotes to award', 'In transit', 'Delayed / at risk', 'PODs to review']) await expect(today.getByText(tile, { exact: true })).toBeVisible();
    // The month tiles, the month selector and the Active shipments table are gone.
    await expect(page.getByText('Shipments booked', { exact: true })).toHaveCount(0);
    // "Freight awarded" is now one line of the rail's month comparison, and nowhere else on Home.
    const rail = page.getByRole('complementary', { name: 'AI insights' });
    await expect(rail.getByText('Freight awarded', { exact: true })).toHaveCount(1);
    await expect(page.getByText('Freight awarded', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('table', { name: 'Active shipments' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Shipment exceptions' })).toBeVisible();

    const decisions = page.getByRole('region', { name: 'Needs your action' });
    const badge = page.getByRole('navigation', { name: 'Main', exact: true }).getByTestId('approvals-badge');
    await expect(badge).toHaveText('7');
    // The list mixes PODs, rate cards and approvals; only an approval row has an Approve button.
    const first = decisions.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Approve' }) }).first();
    // The first line reads "<kind> · <ref>", e.g. "Carrier award · SH-24131" or "Payment · INV-0902".
    const ref = (await first.getByTestId('approval-ref').textContent())!;
    await first.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByRole('status').filter({ hasText: ref })).toBeVisible();
    await expect(badge).toHaveText('6');
    await decisions.getByRole('link', { name: /^View all \d+ items?/ }).click();
    await expect(page).toHaveURL(/\/approvals$/);
  });

  test('Repeat last shipment fills the booking form', async ({ page, request }) => {
    // Its own last shipment (Chennai → Bengaluru, 32ft MXL), whatever ran before.
    const anita = await asUser(request, USERS.shipperHead);
    await book(anita, await refs(anita));
    await loginUi(page, USERS.shipperHead);
    await page.getByRole('link', { name: 'Repeat last shipment' }).click();
    await expect(page).toHaveURL(/\/shipments\/new\?repeat=last$/);
    // A repeat never picks the method: the route and truck show once one is chosen.
    await page.getByRole('radio', { name: /^Broadcast/ }).check();
    await expect(page.getByLabel(/^Pickup( \*)?$/)).not.toHaveValue('');
    await expect(page.getByRole('radio', { name: /^32 ft MXL/ })).toBeChecked();
  });

  test('header search finds a trip from any page', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await book(anita, await refs(anita), { reference: 'HEADER-SEARCH' });
    await loginUi(page, USERS.shipperHead, '/policies');
    await page.getByRole('textbox', { name: 'Search all shipments' }).fill(trip.number);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/shipments\\?q=${trip.number}`));
    await expect(page.getByRole('textbox', { name: 'Search shipments', exact: true })).toHaveValue(trip.number);
    await expect(page.getByRole('row', { name: new RegExp(trip.number) })).toBeVisible();
    await expect(page.getByRole('row')).toHaveCount(2);
  });
});

test.describe('Reports and activity log', () => {
  test('reports show KPIs, lane bars and scorecard; period changes; trips export downloads', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/reports');
    for (const k of ['Freight awarded', 'On-time delivery', 'Average POD time', 'Shipments']) await expect(page.getByText(k, { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('table', { name: 'Freight awarded by lane' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Carrier scorecard', exact: true })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export shipments (CSV)' }).click();
    expect((await download).suggestedFilename()).toBe('shipments-month.csv');
    await page.getByLabel('Period').selectOption('last-month');
    await expect(page.getByRole('heading', { name: 'No awards in this period' })).toBeVisible();
  });

  test('activity log filters by trip and by people; export downloads', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await book(anita, r);
    await carrierAccepts(request, trip.number, r.deccan);
    await loginUi(page, USERS.shipperHead, '/reports');
    await page.getByRole('link', { name: 'Activity log' }).click();
    await expect(page.getByRole('heading', { name: 'Activity log', level: 1 })).toBeVisible();
    await page.getByRole('textbox', { name: 'Shipment number' }).fill(trip.number);
    const rows = page.getByRole('table', { name: 'Activity' }).getByRole('row');
    await expect(rows.filter({ hasText: 'Offered to Deccan Freight Carriers at ₹43,800' })).toHaveCount(1);
    await expect(rows.filter({ hasText: /Deccan Freight Carriers (accepted|was awarded)|Awarded to Deccan Freight Carriers/ }).first()).toBeVisible();
    await expect(rows.filter({ hasNotText: trip.number })).toHaveCount(1); // only the header row lacks it
    await page.getByLabel('Who').selectOption('people');
    await expect(rows.filter({ hasText: 'Booked on the web' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Offered to' })).toHaveCount(0);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    expect((await download).suggestedFilename()).toBe('activity-log.csv');
  });
});

test.describe('My messages', () => {
  test('change language and message types, save, and it persists', async ({ page }) => {
    await loginUi(page, USERS.shipperExec);
    await page.getByTestId('account-menu-button').click(); // My messages lives in the account menu
    await page.getByRole('link', { name: 'My messages' }).click();
    await expect(page.getByRole('heading', { name: 'My messages', level: 1 })).toBeVisible();
    const save = page.getByRole('button', { name: 'Save' });
    await expect(save).toBeDisabled();
    await page.getByLabel('Message language').selectOption('ta');
    const daily = page.getByRole('switch', { name: 'Daily summary at 19:00' });
    await expect(daily).toHaveAttribute('aria-checked', 'false');
    await daily.click();
    await page.getByLabel('Quiet hours').selectOption('22:00-07:00');
    await save.click();
    await expect(page.getByRole('status').filter({ hasText: 'Message settings saved.' })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Message language')).toHaveValue('ta');
    await expect(page.getByRole('switch', { name: 'Daily summary at 19:00' })).toHaveAttribute('aria-checked', 'true');
    // put it back
    await page.getByLabel('Message language').selectOption('en');
    await page.getByRole('switch', { name: 'Daily summary at 19:00' }).click();
    await page.getByLabel('Quiet hours').selectOption('');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Message settings saved.' })).toBeVisible();
  });
});
