import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { driverLogin } from './assistant.docs.helpers';
import { knownTrips, openMoney } from './carrier.reports.helpers';
import { USERS, asUser } from './helpers';

type User = { email: string; password: string };
const report = async (request: APIRequestContext, user: User, period = 'last-month') => {
  const res = await (await asUser(request, user)).get(`/carrier/reports?period=${period}`);
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
};
const byName = <T extends Record<string, unknown>>(rows: T[], key: string, value: string) =>
  rows.find((r) => r[key] === value);

test.describe('Carrier reports API', () => {
  test('lane, scorecard and totals reconcile with known trips; unknown cost is left out', async ({ request }) => {
    const before = await report(request, USERS.carrier);
    const n = knownTrips();
    const after = await report(request, USERS.carrier);

    // (40000-30000)/40000 = 25, (50000-30000)/50000 = 40; cancelled and other-carrier trips are not counted.
    expect(byName(after.lanes, 'lane', `${n.from} → ${n.to}`)).toEqual({
      lane: `${n.from} → ${n.to}`,
      trips: 2,
      marginPct: 32.5,
      unknown: 0,
    });
    expect(byName(after.lanes, 'lane', `${n.from} → ${n.noCost}`)).toEqual({
      lane: `${n.from} → ${n.noCost}`,
      trips: 1,
      marginPct: null,
      unknown: 1,
    });
    // 1 of 2 on time; POD after 2 and 4 days; the one paid invoice took 10 days.
    expect(byName(after.shippers, 'shipper', n.shipper)).toEqual({
      shipper: n.shipper,
      shipments: 3,
      onTimePct: 50,
      avgPodDays: 3,
      paysInDays: 10,
    });

    expect(after.kpis.billed.amount - before.kpis.billed.amount).toBe(41000); // the replaced invoice is not billed
    expect(after.kpis.billed.trips - before.kpis.billed.trips).toBe(1);
    expect(after.kpis.margin.trips - before.kpis.margin.trips).toBe(2);
    expect(after.kpis.margin.unknown - before.kpis.margin.unknown).toBe(1);
    const sum = (k: { pct: number | null; trips: number }) => (k.pct ?? 0) * k.trips;
    expect(sum(after.kpis.margin)).toBeCloseTo(sum(before.kpis.margin) + 65, -1);
    expect(JSON.stringify(after)).not.toMatch(/budget|987654|score/i);

    // Nothing from last month shows as this month's.
    const month = await report(request, USERS.carrier, 'month');
    expect(byName(month.shippers, 'shipper', n.shipper)).toBeUndefined();
  });

  test('unbilled after POD and overdue receivables are as of today', async ({ request }) => {
    const before = (await report(request, USERS.carrier, 'month')).kpis;
    openMoney();
    const after = (await report(request, USERS.carrier, 'month')).kpis;
    expect(after.unbilled.amount - before.unbilled.amount).toBe(11000);
    expect(after.unbilled.trips - before.unbilled.trips).toBe(1);
    expect(after.unbilled.late - before.unbilled.late).toBe(1);
    expect(after.overdue.amount - before.overdue.amount).toBe(7000);
    expect(after.overdue.invoices - before.overdue.invoices).toBe(1);
    expect(after.overdue.shippers - before.overdue.shippers).toBe(1);
  });

  test("another carrier sees only its own trip, never this carrier's figures", async ({ request }) => {
    const n = knownTrips();
    const other = await report(request, USERS.otherCarrier);
    expect(byName(other.shippers, 'shipper', n.shipper)).toMatchObject({ shipments: 1, paysInDays: null });
    expect(byName(other.lanes, 'lane', `${n.from} → ${n.to}`)).toMatchObject({ trips: 1, marginPct: null, unknown: 1 });
    expect(byName(other.lanes, 'lane', `${n.from} → ${n.noCost}`)).toBeUndefined();
    expect(JSON.stringify(other)).not.toMatch(/41000|30000/);
  });

  test('roles: traffic manager sees all, accounts money only, driver, shipper and anonymous refused', async ({
    request,
  }) => {
    const n = knownTrips();
    const traffic = await report(request, USERS.carrierTraffic);
    expect(traffic.moneyOnly).toBe(false);
    expect(byName(traffic.shippers, 'shipper', n.shipper)).toMatchObject({ onTimePct: 50 });

    const accounts = await report(request, USERS.carrierAccounts);
    expect(accounts.moneyOnly).toBe(true);
    expect(byName(accounts.shippers, 'shipper', n.shipper)).toEqual({
      shipper: n.shipper,
      shipments: 3,
      paysInDays: 10,
    });
    const csv = await (await asUser(request, USERS.carrierAccounts)).get('/carrier/reports/export.csv');
    expect(csv.status()).toBe(200);
    expect(await csv.text()).not.toMatch(/On time|POD days/);

    const driver = await driverLogin(request);
    const shipper = await asUser(request, USERS.shipperHead);
    for (const path of ['/carrier/reports', '/carrier/reports/export.csv']) {
      const asDriver = await request.get(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${driver.token}` } });
      expect(asDriver.status()).toBe(403);
      expect((await shipper.get(path)).status()).toBe(403);
      expect((await request.get(`${API_URL}${path}`)).status()).toBe(401);
    }
  });

  test('bad period filters are 400 on the report and the export', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    for (const query of ['period=year', 'period=', 'period=month&period=quarter', 'period[a]=1']) {
      for (const path of ['/carrier/reports', '/carrier/reports/export.csv']) {
        const res = await vijay.get(`${path}?${query}`);
        expect(res.status(), `${path}?${query}`).toBe(400);
        expect((await res.json()).error.fields.period).toContain('Choose a period');
      }
    }
    expect((await (await vijay.get('/carrier/reports')).json()).period.key).toBe('month');
    expect((await (await vijay.get('/carrier/reports?period=quarter')).json()).period.label).toContain(' to ');
  });

  test('export: CSV with the same figures, "not known" for unknown cost, formulas neutralised', async ({ request }) => {
    const n = knownTrips();
    const res = await (await asUser(request, USERS.carrier)).get('/carrier/reports/export.csv?period=last-month');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    expect(res.headers()['content-disposition']).toContain('carrier-report-last-month.csv');
    const lines = (await res.text()).split('\r\n');
    expect(lines).toContain(`${n.from} → ${n.to},2,32.5,0`);
    expect(lines).toContain(`${n.from} → ${n.noCost},1,not known,1`);
    expect(lines).toContain(`'${n.shipper},3,50,3,10`);
    expect(lines.some((l) => l.startsWith('='))).toBe(false);
  });
});
