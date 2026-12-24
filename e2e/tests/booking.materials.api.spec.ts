import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { book, refs, tomorrow, reportAt } from './trips.helpers';

const base = (r: Awaited<ReturnType<typeof refs>>) => ({
  pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '32ft MXL', weightTonnes: 5,
});
const dims = { length: 40, width: 30, height: 30, unit: 'cm' };

test.describe('Booking materials API', () => {
  test('missing quantity and unit are field errors keyed by row', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const res = await anita.post('/bookings', { ...base(r), materials: [{ name: 'Tea' }, { name: 'Salt', packageQty: 5, packageUnit: 'Sacks' }, { name: 'Rice' }] });
    expect(res.status()).toBe(400);
    expect(Object.keys((await res.json()).error.fields).sort()).toEqual(['materials.0.packageQty', 'materials.0.packageUnit', 'materials.2.packageQty', 'materials.2.packageUnit']);
  });

  test('list rules: at least one, at most 10, unique names, quantity 1 to 100000, known unit', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const m = (name: string, packageQty: unknown = 1, packageUnit = 'Boxes') => ({ name, packageQty, packageUnit });
    const fields = async (materials: unknown) => (await (await anita.post('/bookings/preview', { ...base(r), materials })).json()).error?.fields ?? {};
    expect(Object.keys(await fields([]))).toEqual(['materials']);
    expect(Object.keys(await fields(Array.from({ length: 11 }, (_, i) => m(`M${i}`))))).toEqual(['materials']);
    expect(Object.keys(await fields([m('Tea'), m('tea')]))).toEqual(['materials.1.name']);
    expect(Object.keys(await fields([m('Tea', 0)]))).toEqual(['materials.0.packageQty']);
    expect(Object.keys(await fields([m('Tea', 100001)]))).toEqual(['materials.0.packageQty']);
    expect(Object.keys(await fields([m('Tea', 1, 'Trucks')]))).toEqual(['materials.0.packageUnit']);
    expect(await fields([m('Tea', 100000)])).toEqual({});
  });

  test('partial dimensions are refused; oversized needs dimensions on every material', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const line = (name: string, dimensions?: unknown) => ({ name, packageQty: 2, packageUnit: 'Crates', ...(dimensions ? { dimensions } : {}) });
    const partial = await anita.post('/bookings', { ...base(r), materials: [line('Frame', { length: 40, width: 30, unit: 'cm' })] });
    expect(partial.status()).toBe(400);
    expect(Object.keys((await partial.json()).error.fields)).toContain('materials.0.height');
    const noUnit = await anita.post('/bookings', { ...base(r), materials: [line('Frame', { length: 40, width: 30, height: 30 })] });
    expect(Object.keys((await noUnit.json()).error.fields)).toContain('materials.0.dimUnit');

    const over = await anita.post('/bookings', { ...base(r), oversized: true, materials: [line('Frame', dims), line('Panel')] });
    expect(over.status()).toBe(400);
    const keys = Object.keys((await over.json()).error.fields);
    expect(keys.some((k) => k.startsWith('materials.1.'))).toBe(true);
    expect(keys.some((k) => k.startsWith('materials.0.'))).toBe(false);
  });

  test('a multi-material oversized booking round-trips; PATCH replaces the list', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const created = await book(anita, r, {
      oversized: true,
      materials: [
        { name: 'Conveyor', packageQty: 2, packageUnit: 'Crates', dimensions: { length: 320, width: 110, height: 140, unit: 'cm' }, weightKg: null, invoice: null },
        { name: 'Rollers', packageQty: 40, packageUnit: 'Pieces', dimensions: { length: 1.2, width: 0.3, height: 0.3, unit: 'm' }, weightKg: null, invoice: null },
      ],
    });
    const get = async () => (await (await anita.get(`/trips/${created.id}`)).json()).trip;
    const t = await get();
    expect(t.oversized).toBe(true);
    expect(t.material).toBe('Conveyor, Rollers');
    expect(t.materials).toEqual([
      { name: 'Conveyor', packageQty: 2, packageUnit: 'Crates', dimensions: { length: 320, width: 110, height: 140, unit: 'cm' }, weightKg: null, invoice: null },
      { name: 'Rollers', packageQty: 40, packageUnit: 'Pieces', dimensions: { length: 1.2, width: 0.3, height: 0.3, unit: 'm' }, weightKg: null, invoice: null },
    ]);

    const patch = await anita.patch(`/trips/${created.id}`, { oversized: false, materials: [{ name: 'Tea', packageQty: 7, packageUnit: 'Bags' }] });
    expect(patch.status(), await patch.text()).toBe(200);
    const after = await get();
    expect(after.oversized).toBe(false);
    expect(after.material).toBe('Tea');
    expect(after.materials).toEqual([{ name: 'Tea', packageQty: 7, packageUnit: 'Bags', dimensions: null, weightKg: null, invoice: null }]);

    const bad = await anita.patch(`/trips/${created.id}`, { materials: [{ name: 'Tea', packageQty: 0, packageUnit: 'Bags' }] });
    expect(bad.status()).toBe(400);
    expect(Object.keys((await bad.json()).error.fields)).toEqual(['materials.0.packageQty']);
  });
});
