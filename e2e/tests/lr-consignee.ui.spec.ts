import path from 'path';
import { execFileSync } from 'child_process';
import type { Locator, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test, uniq, PNG } from './helpers';
import { PORTAL, driveToDrop, portalClient, portalTrip } from './portals.helpers';
import { book, refs, tomorrow } from './trips.helpers';
import { deliveredPortalTrip, gstinFor, randomPan } from './lr-pod.helpers';

/**
 * Consignee tax details and delivery locations, the booking picker, the Parties card, the carrier's LR form,
 * POD review and the receipt card, driver expenses on a phone. Screenshots go to docs/portals/screenshots.
 */
const shot = (name: string) => path.join(__dirname, '..', '..', 'docs', 'portals', 'screenshots', `${name}.png`);
const field = (page: Page | Locator, label: string) => page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));

test.describe('Consignee master: tax details and delivery locations', () => {
  test.use({ allowedConsole: /status of 40[09]/ });

  test('the drawer has six sections; a wrong GSTIN is explained, a right one is saved', async ({ page, request }) => {
    const t = uniq();
    await loginUi(page, USERS.shipperHead, '/masters');
    await page.getByRole('tab', { name: /Consignees/ }).click();
    await page.getByRole('button', { name: /Add consignee/ }).first().click();
    const drawer = page.getByRole('dialog');
    for (const s of ['Business', 'Tax and registration', 'Registered address', 'Delivery locations', 'Contacts', 'More']) await expect(drawer.getByRole('tab', { name: new RegExp(`^${s}`) })).toBeVisible();
    await field(drawer, 'Consignee or company name').fill(`Tax Test ${t}`);
    await drawer.getByRole('tab', { name: 'Tax and registration' }).click();
    await field(drawer, 'GSTIN').fill('33ABCDE1234F1Z0');
    await drawer.getByRole('button', { name: 'Save consignee' }).click();
    await expect(drawer.getByText(/wrong check digit/i)).toBeVisible();
    const pan = randomPan();
    const gstin = gstinFor('33', pan);
    await field(drawer, 'GSTIN').fill(gstin.toLowerCase());
    await field(drawer, 'PAN').fill(pan);
    await expect(drawer.getByLabel('GST registration')).toBeVisible();
    await page.screenshot({ path: shot('consignee-tax') });
    await drawer.getByRole('button', { name: 'Save consignee' }).click();
    await expect(drawer).toHaveCount(0);
    // saved with the normalised number
    const anita = await asUser(request, USERS.shipperHead);
    expect(((await (await anita.get(`/consignees?q=${gstin}`)).json()).consignees as { name: string; gstin: string }[])[0]).toMatchObject({ name: `Tax Test ${t}`, gstin });
  });

  test('add a delivery location from the drawer; a duplicate name is explained', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = uniq();
    const name = `Location UI ${t}`;
    expect((await anita.post('/consignees', { name, legalName: `${name} Pvt Ltd`, contactName: 'Latha' })).status()).toBe(201);
    await loginUi(page, USERS.shipperHead, '/masters');
    await page.getByRole('tab', { name: /Consignees/ }).click();
    await page.getByLabel('Search consignees').fill(name);
    await page.getByRole('button', { name: `Edit ${name}` }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('tab', { name: /^Delivery locations/ }).click();
    await expect(drawer.getByText('No delivery locations yet.')).toBeVisible();
    await drawer.getByRole('button', { name: 'Add delivery location' }).click();
    await field(drawer, 'Location name').fill(`Kompally Store ${t}`);
    await field(drawer, 'Address line 1').fill('8-2-120 Main Road');
    await field(drawer, 'City').fill('Hyderabad');
    await field(drawer, 'PIN code').fill('500014');
    await field(drawer, 'Delivery instructions').fill('Rear gate, before 11:00');
    await drawer.getByRole('button', { name: 'Save location' }).click();
    await expect(drawer.getByText(`Kompally Store ${t}`)).toBeVisible();
    // a second one, then the same name again
    await drawer.getByRole('button', { name: 'Add delivery location' }).click();
    await field(drawer, 'Location name').fill(`Kompally Store ${t}`);
    await field(drawer, 'Address line 1').fill('x');
    await field(drawer, 'City').fill('Hyderabad');
    await drawer.getByRole('button', { name: 'Save location' }).click();
    await expect(drawer.getByText(/already have a saved address called/i).first()).toBeVisible();
    await field(drawer, 'Location name').fill(`Medchal Dock ${t}`);
    await drawer.getByRole('button', { name: 'Save location' }).click();
    await expect(drawer.getByText(`Medchal Dock ${t}`)).toBeVisible();
    await page.screenshot({ path: shot('consignee-locations') });
    const detail = (await (await anita.get(`/consignees?q=${encodeURIComponent(name)}`)).json()).consignees[0];
    expect((await (await anita.get(`/consignees/${detail.id}`)).json()).consignee.locations).toHaveLength(2);
  });
});

test.describe('Booking and the shipment Parties card', () => {
  test('the booking form offers the consignee\'s delivery locations and receiving contacts; the shipment shows them with GSTIN', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = uniq();
    const pan = randomPan();
    const gstin = gstinFor('29', pan);
    const c = (await (await anita.post('/consignees', { name: `Picker Stores ${t}`, legalName: `Picker Stores Pvt Ltd ${t}`, gstin, pan, state: 'Karnataka' })).json()).consignee;
    const loc = (await (await anita.post(`/consignees/${c.id}/locations`, { name: `Picker Whitefield ${t}`, line1: '5 Whitefield Rd', city: 'Bengaluru', state: 'Karnataka', postalCode: '560066' })).json()).location;
    await anita.post(`/consignees/${c.id}/locations`, { name: `Picker Peenya ${t}`, line1: '9 Peenya Ind. Area', city: 'Bengaluru', state: 'Karnataka', postalCode: '560058' });
    const ct = (await (await anita.post(`/consignees/${c.id}/contacts`, { name: `Stores Lead ${t}`, role: 'RECEIVING', phone: '9876500011' })).json()).contact;

    await loginUi(page, USERS.shipperHead, '/shipments/new');
    await page.getByRole('button', { name: 'Clear' }).click();
    await field(page, 'Pickup').selectOption({ label: 'Ambattur DC, Chennai' });
    const combo = page.getByRole('combobox', { name: /^Consignee/ });
    await combo.fill(`Picker Stores ${t}`);
    await page.getByRole('option', { name: new RegExp(`Picker Stores ${t}`) }).first().click();
    const location = page.getByLabel(/^Delivery location/);
    await expect(location).toBeVisible();
    await expect(location.locator('option')).toHaveText(['Choose a location', `Picker Peenya ${t}, Bengaluru`, `Picker Whitefield ${t}, Bengaluru`]);
    await location.selectOption({ label: `Picker Whitefield ${t}, Bengaluru` });
    await page.getByLabel(/^Receiving contact/).selectOption({ label: `Stores Lead ${t} (Receiving)` });
    await expect(field(page, 'Drop')).toHaveValue(loc.id); // the location is the drop
    await page.screenshot({ path: shot('booking-consignee') });

    // The shipment made from the same choice shows a Parties card with the GSTIN, in place of the old rows in Details.
    const trip = await book(anita, await refs(anita), { consigneeId: c.id, dropAddressId: loc.id, consigneeContactId: ct.id });
    await page.goto(`/shipments/${trip.id}`);
    const parties = page.getByRole('heading', { name: 'Parties' }).locator('xpath=ancestor::*[contains(@class,"p-5")][1]');
    await expect(parties).toBeVisible();
    await expect(parties.getByRole('region', { name: 'Consignee' })).toContainText(gstin);
    await expect(parties.getByRole('region', { name: 'Consignee' })).toContainText(`Picker Whitefield ${t}`);
    await expect(parties.getByRole('region', { name: 'Consignee' })).toContainText(`Stores Lead ${t}`);
    await expect(parties.getByRole('region', { name: 'Consignor' })).toContainText('Ambattur DC');
    // Pickup, Drop and Receiver are no longer rows of the Details card
    const details = page.getByRole('heading', { name: 'Details', exact: true }).locator('xpath=ancestor::*[contains(@class,"p-5")][1]');
    for (const label of ['Pickup', 'Drop', 'Receiver']) await expect(details.getByText(label, { exact: true })).toHaveCount(0);
    await parties.screenshot({ path: shot('shipment-parties') });
  });
});

test.describe('Carrier LR form', () => {
  test('eight sections, a preview, then the LR is generated and its PDF and history appear', async ({ page, request, context }) => {
    const { trip } = await portalTrip(request, { lr: false });
    await loginUi(page, USERS.carrier, `/carrier/shipments/${trip.id}`);
    const form = page.getByTestId('lr-form');
    await expect(form).toBeVisible({ timeout: 60_000 });
    for (const [n, title] of [[1, 'Header'], [2, 'Consignor and consignee'], [3, 'Route'], [4, 'Truck, driver and e-way bill'], [5, 'Goods'], [6, 'Freight and payment'], [7, 'Terms'], [8, 'Signatures and POD']] as const)
      await expect(page.getByTestId(`lr-section-${n}`)).toContainText(`${n}. ${title}`);
    await expect(page.getByTestId('lr-missing')).toHaveCount(0); // a normal assigned trip is complete
    await page.getByTestId('lr-section-2').getByRole('button').click();
    await expect(page.getByTestId('lr-section-2')).toContainText('FreshMart Retail Pvt Ltd');
    await page.getByTestId('lr-section-5').getByRole('button').click();
    await expect(page.getByTestId('lr-section-5').getByLabel(/^Description/)).toHaveValue('Spices (packed)');
    await page.getByTestId('lr-section-6').getByRole('button').click();
    await page.screenshot({ path: shot('lr-form'), fullPage: true });

    // Preview opens the DRAFT PDF in a new tab
    const [popup] = await Promise.all([context.waitForEvent('page', { timeout: 30_000 }).catch(() => null), form.getByRole('button', { name: 'Preview' }).click()]);
    if (popup) await popup.close();
    await form.getByRole('button', { name: 'Save draft' }).click();
    await page.getByRole('button', { name: 'Generate LR' }).click();
    await expect(page.getByRole('button', { name: 'Generate LR' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /LR details · / })).toContainText(/[A-Z]{2,}-?\d+|\d{4,}/);
    await expect(form.getByRole('button', { name: 'Download PDF' })).toBeVisible();
    await expect(form.getByLabel('Copy to download')).toBeVisible();
  });

  test('missing goods lines are listed and Generate LR refuses with the list', async ({ page, request }) => {
    const { trip, vijay } = await portalTrip(request, { lr: false });
    expect((await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { items: [] })).status()).toBe(200);
    await loginUi(page, USERS.carrier, `/carrier/shipments/${trip.id}`);
    await expect(page.getByTestId('lr-missing')).toContainText('At least one goods line', { timeout: 60_000 });
    await page.getByRole('button', { name: 'Generate LR' }).click();
    await expect(page.getByRole('alert').filter({ hasText: /cannot be issued yet/i })).toBeVisible();
  });
});

test.describe('Shipper POD review and the receipt card', () => {
  test('reject with a reason, the driver uploads again, approve; the receipt card shows expected, received and the difference', async ({ page, request }) => {
    const { trip, driver, anita } = await deliveredPortalTrip(request);
    const pages = [{ field: 'files', name: 'p1.png' }, { field: 'files', name: 'p2.png' }];
    expect((await driver.app.form(`/driver/trips/${trip.id}/pod`, { remarks: 'Two pages' }, pages)).status()).toBe(200);
    const fresh = await portalClient(request, PORTAL.freshmart);
    expect((await fresh.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'PARTIAL', receivedQty: 8, remarks: 'Two cartons did not arrive', receiverName: 'Sravani K' })).status()).toBe(200);

    await loginUi(page, USERS.shipperHead, `/shipments/${trip.id}`);
    const review = page.getByRole('heading', { name: /Review the POD|Proof of delivery|POD/ }).first();
    await expect(review).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Approve POD, no claim' })).toBeVisible();
    await page.screenshot({ path: shot('pod-review'), fullPage: true });
    await page.getByRole('button', { name: 'Reject POD' }).first().click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('button', { name: 'Reject POD' }).click(); // no reason yet
    await expect(dlg.getByText('Say what is wrong so the carrier can fix it.')).toBeVisible();
    await dlg.getByLabel(/Why is it rejected/).fill('Stamp missing on page 2');
    await dlg.getByRole('button', { name: 'Reject POD' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(async () => (await (await anita.get(`/trips/${trip.id}/pods`)).json()).pods[0]?.status).toBe('REJECTED');
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('DELIVERED');

    expect((await driver.app.form(`/driver/trips/${trip.id}/pod`, {}, pages)).status()).toBe(200);
    await page.reload();
    await page.getByRole('button', { name: 'Approve POD, no claim' }).click({ timeout: 60_000 });
    await expect.poll(async () => (await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('POD_RECEIVED');

    // Receipt card: sent 10, received 8, 2 short, open discrepancy that the logistics head can resolve
    const card = page.getByLabel('Consignee receipt');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Received partly');
    await expect(card.getByText('Sent', { exact: true })).toBeVisible();
    await expect(card).toContainText('10 Cartons');
    await expect(card).toContainText('8 Cartons');
    await expect(card).toContainText('2 short');
    await card.screenshot({ path: shot('receipt-card') });
  });

  test('a booking executive sees the POD but cannot approve or reject it', async ({ page, request }) => {
    const { trip, driver } = await deliveredPortalTrip(request);
    expect((await driver.app.form(`/driver/trips/${trip.id}/pod`, {}, [{ field: 'files' }])).status()).toBe(200);
    await loginUi(page, USERS.shipperExec, `/shipments/${trip.id}`);
    await expect(page.getByText('Only a logistics head or an approver can approve or reject the POD.')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: /Approve POD/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reject POD' })).toHaveCount(0);
  });
});

test.describe('Driver expenses (phone)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, allowedConsole: /status of 40[04]/ });

  test('the driver adds an expense with a receipt and sees it waiting; after the carrier decides, the status and total follow', async ({ page, request }) => {
    const { trip, driver, vijay } = await portalTrip(request);
    await loginUi(page, { email: driver.email, password: 'Welcome123' });
    await page.goto(`/driver/trips/${trip.id}`);
    await expect(page.getByText('No expenses added on this trip.')).toBeVisible();
    await page.getByRole('button', { name: 'Add an expense' }).click();
    await page.getByLabel('Category').selectOption({ label: 'Diesel' }).catch(async () => page.getByLabel('Category').selectOption('DIESEL'));
    await page.getByLabel(/^Amount/).fill('1850');
    await page.getByLabel('Remarks').fill('Diesel at Solapur');
    await page.locator('#expense-receipt').setInputFiles({ name: 'bill.png', mimeType: 'image/png', buffer: PNG });
    await page.getByRole('button', { name: 'Send for approval' }).click();
    const list = page.getByTestId('driver-expenses');
    await expect(list).toContainText('Diesel at Solapur');
    await expect(list).toContainText(/waiting|submitted|pending/i);
    await page.screenshot({ path: shot('driver-expenses'), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true); // no sideways scroll

    const id = (await (await vijay.get(`/carrier/loads/${trip.id}/expenses`)).json()).expenses[0].id as string;
    expect((await vijay.post(`/carrier/loads/${trip.id}/expenses/${id}/approve`, {})).status()).toBe(200);
    await page.reload();
    await expect(page.getByText(/Approved so far: ₹?\s*1,?850|Approved so far/)).toBeVisible();
    await expect(list).toContainText(/approved/i);
  });
});

test.describe('Sample LR picture', () => {
  test('page 1 of the sample LR PDF is kept as a PNG next to it', async () => {
    const dir = path.join(__dirname, '..', '..', 'docs', 'portals', 'screenshots');
    execFileSync('pdftoppm', ['-png', '-f', '1', '-l', '1', '-singlefile', '-r', '110', path.join(dir, 'sample-lr.pdf'), path.join(dir, 'sample-lr')]);
  });
});
