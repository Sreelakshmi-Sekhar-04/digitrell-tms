import { expect, test } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { PORTAL, portalClient } from './portals.helpers';
import { book, refs } from './trips.helpers';
import { SEEDED_GSTIN, deliveredPortalTrip, errOf, gstinFor, randomPan } from './lr-pod.helpers';

/** Consignee master: tax details, delivery locations, contacts, search, edit, status. API first. */
const phone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

test.describe('Consignee master: create and tax details', () => {
  test('the independent GSTIN helper reproduces a published, valid GSTIN', () => {
    expect(gstinFor(SEEDED_GSTIN.state, SEEDED_GSTIN.pan)).toBe(SEEDED_GSTIN.value);
  });

  test('a consignee is created with only a name; a full tax record is stored with the derived state code', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = uniq();
    const bare = await anita.post('/consignees', { name: `Bare ${t}` });
    expect(bare.status(), await bare.text()).toBe(201);
    expect((await bare.json()).consignee).toMatchObject({ gstin: null, pan: null, gstRegType: 'REGULAR', isActive: true });

    const pan = randomPan();
    const gstin = gstinFor('33', pan);
    const res = await anita.post('/consignees', {
      name: `Sri Lakshmi ${t}`, legalName: `Sri Lakshmi Traders Pvt Ltd ${t}`, tradeName: 'SLT', businessType: 'Distributor', gstRegType: 'REGULAR',
      // spaces and lower case are tidied
      gstin: ` ${gstin.toLowerCase().slice(0, 7)} ${gstin.slice(7).toLowerCase()} `, pan: pan.toLowerCase(), contactName: 'Lakshmi', phone: phone(),
      line1: '12 Mount Road', city: 'Chennai', state: 'Tamil Nadu', postalCode: '600002', paymentTerms: '30 days', deliveryWindow: '09:00-17:00',
    });
    expect(res.status(), await res.text()).toBe(201);
    const c = (await res.json()).consignee;
    expect(c).toMatchObject({ gstin, pan, gstStateCode: '33', stateCode: '33', legalName: `Sri Lakshmi Traders Pvt Ltd ${t}`, paymentTerms: '30 days' });
    const again = (await (await anita.get(`/consignees/${c.id}`)).json()).consignee;
    expect(again).toMatchObject({ gstin, pan, tradeName: 'SLT', businessType: 'Distributor' });
  });

  test('GSTIN, PAN and CIN errors: format, check digit, state code, state mismatch, PAN mismatch, unregistered', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = uniq();
    const pan = randomPan();
    const good = gstinFor('29', pan);
    const field = async (body: Record<string, unknown>, key: string) => {
      const res = await anita.post('/consignees', { name: `Bad ${t} ${uniq()}`, ...body });
      expect(res.status(), JSON.stringify(body)).toBe(400);
      return (await errOf(res)).fields![key];
    };
    expect(await field({ gstin: 'ABC123' }, 'gstin')).toMatch(/15-character GSTIN/);
    expect(await field({ gstin: good.slice(0, 14) }, 'gstin')).toMatch(/15-character GSTIN/); // 14 characters
    // check digit: change the last character to another valid one
    const wrongCheck = good.slice(0, 14) + (good[14] === 'A' ? 'B' : 'A');
    expect(await field({ gstin: wrongCheck }, 'gstin')).toMatch(/check digit/);
    // state code 99 does not exist (with a correct check digit for the rest)
    expect(await field({ gstin: gstinFor('99', pan) }, 'gstin')).toMatch(/state code 99/);
    // GSTIN from Karnataka (29) but the consignee's state is Tamil Nadu (33)
    expect(await field({ gstin: good, state: 'Tamil Nadu' }, 'gstin')).toMatch(/Karnataka.*29.*Tamil Nadu.*33/);
    expect(await field({ pan: 'ABCDE12345' }, 'pan')).toMatch(/10-character PAN/);
    expect(await field({ pan: 'ABCDE1234' }, 'pan')).toMatch(/10-character PAN/);
    expect(await field({ gstin: good, pan: randomPan() }, 'pan')).toMatch(/does not match the PAN inside the GSTIN/);
    expect(await field({ cin: 'NOTACIN' }, 'cin')).toMatch(/21-character CIN/);
    expect(await field({ gstRegType: 'UNREGISTERED', gstin: good }, 'gstin')).toMatch(/unregistered consignee has no GSTIN/i);
    expect(await field({ gstRegType: 'NONSENSE' }, 'gstRegType')).toBeTruthy();
    expect(await field({ postalCode: '12345' }, 'postalCode')).toMatch(/6-digit/);
    // The matching GSTIN with the right state is fine, and so is an unregistered consignee with no GSTIN.
    expect((await anita.post('/consignees', { name: `Ok ${t}`, gstin: good, pan, state: 'Karnataka' })).status()).toBe(201);
    const unreg = await anita.post('/consignees', { name: `Unreg ${t}`, gstRegType: 'UNREGISTERED' });
    expect(unreg.status(), await unreg.text()).toBe(201);
    expect((await unreg.json()).consignee.gstRegType).toBe('UNREGISTERED');
  });

  test('a duplicate GSTIN is refused with 409 and points at the saved record; the same PAN with another GSTIN is allowed', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = uniq();
    const pan = randomPan();
    const gstin = gstinFor('33', pan);
    const first = await anita.post('/consignees', { name: `GST Dup A ${t}`, gstin, pan });
    expect(first.status(), await first.text()).toBe(201);
    const a = (await first.json()).consignee;
    const dup = await anita.post('/consignees', { name: `GST Dup B ${t}`, gstin });
    expect(dup.status()).toBe(409);
    const err = await errOf(dup);
    expect(err.code).toBe('DUPLICATE_CONSIGNEE');
    expect(err.fields!.gstin).toContain(a.number);
    expect(err.duplicateOf).toMatchObject({ id: a.id, number: a.number });
    // Same company, another state registration: one PAN, a different GSTIN.
    const branch = await anita.post('/consignees', { name: `GST Dup Branch ${t}`, gstin: gstinFor('29', pan), pan });
    expect(branch.status(), await branch.text()).toBe(201);
    expect((await branch.json()).possibleDuplicates.map((d: { id: string }) => d.id)).toContain(a.id);
    // Another shipper may hold the same GSTIN: master data is per shipper.
    const meera = await asUser(request, USERS.otherShipper);
    expect((await meera.post('/consignees', { name: `GST Dup Other ${t}`, gstin })).status()).toBe(201);
  });
});

test.describe('Consignee master: edit, search, status', () => {
  test('edit changes the fields; a bad or duplicate GSTIN on edit is refused; clearing the GSTIN works', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = uniq();
    const pan = randomPan();
    const a = (await (await anita.post('/consignees', { name: `Edit A ${t}`, gstin: gstinFor('33', pan), pan, state: 'Tamil Nadu' })).json()).consignee;
    const otherPan = randomPan();
    const bGst = gstinFor('36', otherPan);
    const b = (await (await anita.post('/consignees', { name: `Edit B ${t}`, gstin: bGst, pan: otherPan })).json()).consignee;

    const ok = await anita.patch(`/consignees/${a.id}`, { name: `Edit A Renamed ${t}`, contactName: 'Ravi', paymentTerms: '45 days' });
    expect(ok.status(), await ok.text()).toBe(200);
    expect((await ok.json()).consignee).toMatchObject({ name: `Edit A Renamed ${t}`, contactName: 'Ravi', paymentTerms: '45 days', gstin: a.gstin });

    const bad = await anita.patch(`/consignees/${a.id}`, { gstin: 'XYZ' });
    expect(bad.status()).toBe(400);
    expect((await errOf(bad)).fields!.gstin).toBeTruthy();
    // the state on file (Tamil Nadu) must still fit a changed GSTIN
    const mismatch = await anita.patch(`/consignees/${a.id}`, { gstin: gstinFor('29', pan) });
    expect(mismatch.status()).toBe(400);
    expect((await errOf(mismatch)).fields!.gstin).toMatch(/Karnataka/);
    const dup = await anita.patch(`/consignees/${a.id}`, { gstin: bGst, pan: otherPan, state: 'Telangana' });
    expect(dup.status()).toBe(409);
    expect((await errOf(dup)).duplicateOf.id).toBe(b.id);
    // renaming onto another consignee's name is a duplicate too
    expect((await anita.patch(`/consignees/${a.id}`, { name: `Edit B ${t}` })).status()).toBe(409);

    const cleared = await anita.patch(`/consignees/${a.id}`, { gstin: null, pan: null });
    expect(cleared.status(), await cleared.text()).toBe(200);
    expect((await cleared.json()).consignee).toMatchObject({ gstin: null, pan: null });
  });

  test('search finds a consignee by GSTIN, PAN, legal name, trade contact and number; blank search lists active ones', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = uniq();
    const pan = randomPan();
    const gstin = gstinFor('29', pan);
    const c = (await (await anita.post('/consignees', { name: `Searchable ${t}`, legalName: `Zephyr Cold Chain Pvt Ltd ${t}`, gstin, pan, contactName: `Contact${t}` })).json()).consignee;
    const ids = async (q: string) => ((await (await anita.get(`/consignees?q=${encodeURIComponent(q)}`)).json()).consignees as { id: string }[]).map((x) => x.id);
    expect(await ids(gstin)).toEqual([c.id]);
    expect(await ids(gstin.toLowerCase())).toEqual([c.id]);
    expect(await ids(gstin.slice(0, 9))).toContain(c.id); // part of the GSTIN
    expect(await ids(pan)).toContain(c.id);
    expect(await ids(`zephyr cold chain pvt ltd ${t}`)).toEqual([c.id]);
    expect(await ids(`Contact${t}`)).toEqual([c.id]);
    expect(await ids(c.number)).toContain(c.id);
    expect(await ids(`no-such-${t}`)).toEqual([]);
    // another shipper never sees it
    const meera = await asUser(request, USERS.otherShipper);
    expect(((await (await meera.get(`/consignees?q=${gstin}`)).json()).consignees as unknown[]).length).toBe(0);
  });

  test('deactivate and reactivate: the list filters, booking refuses an inactive consignee, history and logins stay', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const t = uniq();
    const c = (await (await anita.post('/consignees', { name: `Status ${t}` })).json()).consignee;
    const listed = async (status?: string) => ((await (await anita.get(`/consignees?q=${encodeURIComponent(`Status ${t}`)}${status ? `&status=${status}` : ''}`)).json()).consignees as { id: string }[]).map((x) => x.id);
    expect(await listed()).toEqual([c.id]);
    expect((await anita.patch(`/consignees/${c.id}`, { isActive: false })).status()).toBe(200);
    expect(await listed()).toEqual([]);
    expect(await listed('inactive')).toEqual([c.id]);
    expect(await listed('all')).toEqual([c.id]);
    const refused = await anita.post('/bookings', { pickupAddressId: r.ambattur, dropAddressId: r.hosur, consigneeId: c.id, truckType: '32ft MXL', pickupDate: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10), materials: [{ name: 'Tea', packageQty: 1, packageUnit: 'Cartons' }], weightTonnes: 1 });
    expect(refused.status()).toBe(400);
    expect((await errOf(refused)).fields!.consigneeId).toMatch(/active consignees/);
    expect((await anita.patch(`/consignees/${c.id}`, { isActive: true })).status()).toBe(200);
    expect(await listed()).toEqual([c.id]);
    const trip = await book(anita, r, { consigneeId: c.id });
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.consignee).toMatchObject({ id: c.id });
  });
});

test.describe('Consignee master: delivery locations and contacts', () => {
  test('several delivery locations: add, validate, edit, duplicate name, deactivate; the detail lists them', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = uniq();
    const c = (await (await anita.post('/consignees', { name: `Locations ${t}` })).json()).consignee;
    const base = { name: `Warehouse A ${t}`, line1: 'Plot 4, SIPCOT', city: 'Hosur', state: 'Tamil Nadu', postalCode: '635126', contactName: 'Gate', contactPhone: phone(), instructions: 'Gate 2' };
    const a = await anita.post(`/consignees/${c.id}/locations`, base);
    expect(a.status(), await a.text()).toBe(201);
    const locA = (await a.json()).location;
    expect(locA).toMatchObject({ name: base.name, city: 'Hosur', isActive: true });
    const b = await anita.post(`/consignees/${c.id}/locations`, { ...base, name: `Store B ${t}`, city: 'Bengaluru', state: 'Karnataka', postalCode: '560001' });
    expect(b.status(), await b.text()).toBe(201);
    const locB = (await b.json()).location;

    const missing = await anita.post(`/consignees/${c.id}/locations`, { name: `Bad ${t}` });
    expect(missing.status()).toBe(400);
    expect(Object.keys((await errOf(missing)).fields!).sort()).toEqual(['city', 'line1']);
    const pin = await anita.post(`/consignees/${c.id}/locations`, { ...base, name: `Pin ${t}`, postalCode: '12' });
    expect(pin.status()).toBe(400);
    const dup = await anita.post(`/consignees/${c.id}/locations`, base);
    expect(dup.status()).toBe(409);
    expect((await errOf(dup)).code).toBe('DUPLICATE_LOCATION');

    const edit = await anita.patch(`/consignees/${c.id}/locations/${locA.id}`, { instructions: 'Gate 3, call first', area: 'SIPCOT' });
    expect(edit.status(), await edit.text()).toBe(200);
    expect((await edit.json()).location).toMatchObject({ instructions: 'Gate 3, call first', area: 'SIPCOT' });

    let detail = (await (await anita.get(`/consignees/${c.id}`)).json()).consignee;
    expect(detail.locations.map((l: { id: string }) => l.id).sort()).toEqual([locA.id, locB.id].sort());
    const off = await anita.delete(`/consignees/${c.id}/locations/${locB.id}`);
    expect(off.status(), await off.text()).toBe(200);
    expect((await off.json()).location.isActive).toBe(false);
    detail = (await (await anita.get(`/consignees/${c.id}`)).json()).consignee;
    expect(detail.locations.find((l: { id: string }) => l.id === locB.id).isActive).toBe(false);
    // the location is a saved drop address of the shipper
    const addresses = (await (await anita.get('/addresses')).json()).addresses as { id: string }[];
    expect(addresses.map((x) => x.id)).toContain(locA.id);
  });

  test('contacts: receiving and accounts people are added, edited and deactivated; the name is required', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = uniq();
    const c = (await (await anita.post('/consignees', { name: `Contacts ${t}` })).json()).consignee;
    expect((await anita.post(`/consignees/${c.id}/contacts`, { phone: phone() })).status()).toBe(400);
    const r = await anita.post(`/consignees/${c.id}/contacts`, { name: 'Stores Incharge', role: 'RECEIVING', designation: 'Stores', phone: phone(), email: `stores.${t}@x.test` });
    expect(r.status(), await r.text()).toBe(201);
    const recv = (await r.json()).contact;
    expect(recv).toMatchObject({ role: 'RECEIVING', name: 'Stores Incharge', isActive: true });
    const a = await anita.post(`/consignees/${c.id}/contacts`, { name: 'Accounts Desk', role: 'ACCOUNTS' });
    expect((await a.json()).contact.role).toBe('ACCOUNTS');
    expect((await anita.post(`/consignees/${c.id}/contacts`, { name: 'Bad Role', role: 'CEO' })).status()).toBe(400);
    const edit = await anita.patch(`/consignees/${c.id}/contacts/${recv.id}`, { designation: 'Dock supervisor' });
    expect((await edit.json()).contact.designation).toBe('Dock supervisor');
    expect((await (await anita.delete(`/consignees/${c.id}/contacts/${recv.id}`)).json()).contact.isActive).toBe(false);
    const detail = (await (await anita.get(`/consignees/${c.id}`)).json()).consignee;
    expect(detail.contacts).toHaveLength(2);
  });

  test('isolation: another shipper gets 404 on the consignee, its locations and contacts; carriers and portals are refused', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    const t = uniq();
    const c = (await (await anita.post('/consignees', { name: `Private ${t}` })).json()).consignee;
    const loc = (await (await anita.post(`/consignees/${c.id}/locations`, { name: `Private Loc ${t}`, line1: 'x', city: 'Pune' })).json()).location;
    const ct = (await (await anita.post(`/consignees/${c.id}/contacts`, { name: 'Pat' })).json()).contact;
    expect((await meera.get(`/consignees/${c.id}`)).status()).toBe(404);
    expect((await meera.post(`/consignees/${c.id}/locations`, { name: 'Mine', line1: 'x', city: 'Pune' })).status()).toBe(404);
    expect((await meera.patch(`/consignees/${c.id}/locations/${loc.id}`, { city: 'Goa' })).status()).toBe(404);
    expect((await meera.delete(`/consignees/${c.id}/locations/${loc.id}`)).status()).toBe(404);
    expect((await meera.post(`/consignees/${c.id}/contacts`, { name: 'Mine' })).status()).toBe(404);
    expect((await meera.patch(`/consignees/${c.id}/contacts/${ct.id}`, { name: 'Hijack' })).status()).toBe(404);
    // a location of one consignee cannot be edited through another consignee of the same shipper
    const other = (await (await anita.post('/consignees', { name: `Private 2 ${t}` })).json()).consignee;
    expect((await anita.patch(`/consignees/${other.id}/locations/${loc.id}`, { city: 'Goa' })).status()).toBe(404);
    expect((await (await asUser(request, USERS.carrier)).get(`/consignees/${c.id}`)).status()).toBe(403);
    expect((await (await portalClient(request, PORTAL.freshmart)).get(`/consignees/${c.id}`)).status()).toBe(403);
    expect((await (await portalClient(request, PORTAL.ramesh)).post('/consignees', { name: 'x' })).status()).toBe(403);
  });
});

test.describe('Booking and shipments with a consignee, delivery location and receiving contact', () => {
  const makeConsignee = async (anita: Awaited<ReturnType<typeof asUser>>, city = 'Bengaluru') => {
    const t = uniq();
    const c = (await (await anita.post('/consignees', { name: `Booked ${t}`, legalName: `Booked Legal ${t}`, gstin: gstinFor('29', randomPan()), state: 'Karnataka' })).json()).consignee;
    const loc = (await (await anita.post(`/consignees/${c.id}/locations`, { name: `Booked Store ${t}`, line1: '5 Whitefield Main Rd', city, state: 'Karnataka', postalCode: '560066', contactName: 'Gate', contactPhone: phone() })).json()).location;
    const contact = (await (await anita.post(`/consignees/${c.id}/contacts`, { name: `Receiver ${t}`, role: 'RECEIVING', phone: phone() })).json()).contact;
    return { t, c, loc, contact };
  };

  test('booking picks the consignee, its delivery location (the drop) and a receiving contact; the shipment detail shows them', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const { c, loc, contact } = await makeConsignee(anita);
    const trip = await book(anita, r, { consigneeId: c.id, dropAddressId: loc.id, consigneeContactId: contact.id });
    const t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.consignee).toMatchObject({ id: c.id, name: c.name, gstin: c.gstin, legalName: c.legalName });
    expect(t.drop).toMatchObject({ name: loc.name, city: 'Bengaluru' });
    expect(JSON.stringify(t)).toContain(contact.name);
    expect(t.consigneeHistory.map((h: { action: string }) => h.action)).toEqual(['CONSIGNEE_ASSIGNED']);
    // the consignee's recent shipments list it
    expect((await (await anita.get(`/consignees/${c.id}`)).json()).consignee.recentShipments.map((s: { id: string }) => s.id)).toContain(trip.id);
  });

  test('a location or contact of another consignee, or of nobody, is refused at booking', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const a = await makeConsignee(anita);
    const b = await makeConsignee(anita);
    const wrongLoc = await anita.post('/bookings', { pickupAddressId: r.ambattur, dropAddressId: b.loc.id, consigneeId: a.c.id, truckType: '32ft MXL', pickupDate: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10), materials: [{ name: 'Tea', packageQty: 1, packageUnit: 'Cartons' }], weightTonnes: 1 });
    expect(wrongLoc.status()).toBe(400);
    expect((await errOf(wrongLoc)).fields!.dropAddressId).toMatch(/another consignee/);
    const wrongContact = await anita.post('/bookings', { pickupAddressId: r.ambattur, dropAddressId: a.loc.id, consigneeId: a.c.id, consigneeContactId: b.contact.id, truckType: '32ft MXL', pickupDate: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10), materials: [{ name: 'Tea', packageQty: 1, packageUnit: 'Cartons' }], weightTonnes: 1 });
    expect(wrongContact.status()).toBe(400);
    expect((await errOf(wrongContact)).fields!.consigneeContactId).toBeTruthy();
    // another shipper's consignee
    const meera = await asUser(request, USERS.otherShipper);
    const foreign = await anita.post('/bookings', { pickupAddressId: r.ambattur, dropAddressId: r.hosur, consigneeId: 'does-not-exist', truckType: '32ft MXL', pickupDate: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10), materials: [{ name: 'Tea', packageQty: 1, packageUnit: 'Cartons' }], weightTonnes: 1 });
    expect(foreign.status()).toBe(400);
    expect((await meera.put(`/trips/${(await book(anita, r)).id}/consignee`, { consigneeId: a.c.id })).status()).toBe(404);
  });

  test('change the consignee: a reason is needed, the location and contact move with it, every change stays in the history', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const a = await makeConsignee(anita);
    const b = await makeConsignee(anita);
    const trip = await book(anita, r, { consigneeId: a.c.id, dropAddressId: a.loc.id });
    const noReason = await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: b.c.id, locationId: b.loc.id });
    expect(noReason.status()).toBe(400);
    expect((await errOf(noReason)).fields!.reason).toBeTruthy();
    // the new consignee's location, not the old one
    expect((await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: b.c.id, locationId: a.loc.id, reason: 'Order moved' })).status()).toBe(400);
    const ok = await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: b.c.id, locationId: b.loc.id, contactId: b.contact.id, reason: 'Order moved to the other store' });
    expect(ok.status(), await ok.text()).toBe(200);
    const body = await ok.json();
    expect(body.history.map((h: { action: string }) => h.action)).toEqual(['CONSIGNEE_ASSIGNED', 'CONSIGNEE_CHANGED']);
    const t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.consignee.id).toBe(b.c.id);
    expect(t.drop.name).toBe(b.loc.name);
    expect(t.consigneeHistory[1]).toMatchObject({ action: 'CONSIGNEE_CHANGED', from: a.c.name, to: b.c.name, reason: 'Order moved to the other store', by: USERS.shipperHead.name });
    // picking the same thing again changes nothing
    expect((await (await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: b.c.id, locationId: b.loc.id })).json()).changed).toBe(false);
    // clear
    expect((await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: null, reason: 'Sold to a walk-in' })).status()).toBe(200);
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.consignee).toBeNull();
    // a delivery location in another city cannot be chosen after booking (the lane and rate follow the city)
    const far = await makeConsignee(anita, 'Mysuru');
    const rebook = await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: far.c.id, locationId: far.loc.id });
    expect(rebook.status()).toBe(409);
    expect((await errOf(rebook)).code).toBe('REBOOK');
  });

  test('who may assign: no other shipper, carrier or portal; an inactive consignee and a delivered shipment are refused; accounts role is refused', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const a = await makeConsignee(anita);
    const trip = await book(anita, r);
    expect((await (await asUser(request, USERS.otherShipper)).put(`/trips/${trip.id}/consignee`, { consigneeId: a.c.id })).status()).toBe(404);
    expect((await (await asUser(request, USERS.carrier)).put(`/trips/${trip.id}/consignee`, { consigneeId: a.c.id })).status()).toBe(403);
    expect([401, 403]).toContain((await (await portalClient(request, PORTAL.ramesh)).put(`/trips/${trip.id}/consignee`, { consigneeId: a.c.id })).status());
    expect([401, 403]).toContain((await (await portalClient(request, PORTAL.freshmart)).put(`/trips/${trip.id}/consignee`, { consigneeId: a.c.id })).status());
    // the demo company's accounts-payable user is a shipper role without the assign permission
    const accounts = await asUser(request, USERS.demoAccounts);
    const theirs = ((await (await accounts.get('/trips?days=all')).json()).trips as { id: string }[])[0];
    const denied = await accounts.put(`/trips/${theirs.id}/consignee`, { consigneeId: a.c.id });
    expect(denied.status()).toBe(403);
    expect((await errOf(denied)).message).toMatch(/cannot change the consignee/);
    // an inactive consignee
    await anita.patch(`/consignees/${a.c.id}`, { isActive: false });
    expect((await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: a.c.id })).status()).toBe(400);
    expect((await anita.get(`/trips/${trip.id}`).then((x) => x.json())).trip.consignee).toBeNull();
  });

  test('the consignee cannot be changed after delivery', async ({ request }) => {
    const { trip, anita } = await deliveredPortalTrip(request);
    const other = await makeConsignee(anita, 'Hyderabad');
    const res = await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: other.c.id, reason: 'late change' });
    expect(res.status()).toBe(409);
    expect((await errOf(res)).code).toBe('WRONG_STATE');
  });
});
