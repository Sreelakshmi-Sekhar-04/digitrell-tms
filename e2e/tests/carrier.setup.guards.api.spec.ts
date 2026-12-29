import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';

test.describe('Carrier setup guards (API)', () => {
  test('LR series: once LRs are issued the prefix and counter cannot go back; the write is compare-and-swap', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const { lrSeries } = await (await vijay.get('/carrier/lr-series')).json();
    expect(lrSeries).toBeTruthy();
    if (!lrSeries.inUse) test.skip(true, 'no LR issued yet for this carrier in this database');
    const other = lrSeries.prefix === 'ZZ' ? 'YY' : 'ZZ';
    const prefix = await vijay.put('/carrier/lr-series', { prefix: other, nextNumber: lrSeries.nextNumber });
    expect([400, 409]).toContain(prefix.status());
    const back = await vijay.put('/carrier/lr-series', { prefix: lrSeries.prefix, nextNumber: Math.max(1, lrSeries.nextNumber - 1) });
    expect([400, 409]).toContain(back.status());
    // Terms can still change; an unchanged prefix and counter go through.
    const same = await vijay.put('/carrier/lr-series', { prefix: lrSeries.prefix, nextNumber: lrSeries.nextNumber });
    expect(same.status(), await same.text()).toBe(200);
  });

  test('a GSTIN another company already has is a friendly 409, not a 500', async ({ request }) => {
    const gstin = '27QWERT9876Y1Z5';
    const arjun = await asUser(request, USERS.otherCarrier);
    const first = await arjun.put('/carrier/profile', { gstin });
    expect(first.status(), await first.text()).toBe(200);
    const vijay = await asUser(request, USERS.carrier);
    const dup = await vijay.put('/carrier/profile', { gstin });
    expect(dup.status(), 'needs the unique index on Company.gstin').toBe(409);
    expect(JSON.stringify(await dup.json())).toContain('This GSTIN is already registered');
  });
});
