import { execFileSync } from 'child_process';
import path from 'path';
import { expect, type APIRequestContext } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { USERS, asUser, uniq, apiLogin } from './helpers';
import { freshFleet } from './lr.helpers';
import { PUNE, bookPune, carrierAccepts, carrierPasses, refs } from './trips.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;

/** Today in India, YYYY-MM-DD. */
export const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
/** The IST calendar date `n` days after the IST date of `from`. */
export const istDatePlus = (from: Date, n: number) => new Date(from.getTime() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);
/** The moment the mock ends validity: 23:59:59 India time, `days` after generation. */
export const endOfValidity = (generatedAt: string, days: number) => new Date(`${istDatePlus(new Date(generatedAt), days)}T23:59:59+05:30`).toISOString();

/** One invoice with one goods line: taxable 100,000 + 18% IGST = 118,000 unless overridden. */
export interface InvSpec { number?: string; value?: number; taxable?: number; hsnCode?: string | null; igstRate?: number; fail?: string; gstins?: { fromGstin?: string; toGstin?: string } }

export function invoiceLine(i: InvSpec, tag: string, oversized = false) {
  const number = i.fail ? `${i.number ?? `INV-${tag}`}-FAIL-${i.fail}` : (i.number ?? `INV-${tag}`);
  const taxable = i.taxable ?? 100000;
  const rate = i.igstRate ?? 18;
  return {
    name: `Spices ${number}`, packageQty: 10, packageUnit: 'Cartons', weightKg: 100,
    ...(oversized ? { dimensions: { length: 6, width: 2.4, height: 2.4, unit: 'm' } } : {}),
    invoice: { number, date: today(), value: i.value ?? round2(taxable + (taxable * rate) / 100) },
    ...(i.hsnCode === null ? {} : { hsnCode: i.hsnCode ?? '09109100' }),
    uqc: 'CTN', quantity: 10, taxableValue: taxable, igstRate: rate,
  };
}
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Pune to Hyderabad (interstate MH to TG), awarded to Kaveri, one goods invoice per entry in `invoices`.
 * `assign` also gives it a fresh truck and driver (TRUCK_CONFIRMED).
 */
export async function ewbTrip(request: APIRequestContext, opts: { invoices?: InvSpec[]; assign?: boolean; oversized?: boolean; northstar?: boolean } = {}) {
  const anita = await asUser(request, USERS.shipperHead);
  const vijay = await asUser(request, opts.northstar ? USERS.otherCarrier : USERS.carrier);
  const divya = await asUser(request, USERS.carrierTraffic);
  const r = await refs(anita);
  const tag = uniq();
  const specs = opts.invoices ?? [{}];
  const materials = specs.map((s, i) => invoiceLine({ ...s, number: s.number ?? `INV-${tag}-${i + 1}` }, tag, opts.oversized));
  const trip = await bookPune(anita, r, { materials, weightTonnes: 9, ...(opts.oversized ? { oversized: true } : {}) });
  if (opts.northstar) {
    // Kaveri passes; NorthStar holds the next offer and accepts.
    expect((await carrierPasses(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
    expect((await carrierAccepts(request, trip.number, r.northstar)).status()).toBe(200);
  } else expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
  let fleet: Awaited<ReturnType<typeof freshFleet>> | null = null;
  if (opts.assign !== false) {
    fleet = await freshFleet(request);
    const res = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: fleet.truck.id, driverId: fleet.driver.id });
    expect(res.status(), await res.text()).toBe(200);
  }
  const inv = await invoicesOf(anita, trip.id);
  return { anita, vijay, divya, trip, tag, fleet, invoices: inv, invoiceId: inv[0].id, invoiceNumbers: inv.map((i) => i.number), r };
}

export async function invoicesOf(anita: Client, tripId: string) {
  const res = await anita.get(`/trips/${tripId}/goods-invoices`);
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()).invoices as { id: string; number: string; value: number; locked: boolean; materials: { id: string; name: string }[] }[];
}

export const GEN = { distanceKm: 300, withVehicle: true };
export const generate = (c: Client, tripId: string, invoiceId: string, body: Record<string, unknown> = GEN) => c.post(`/carrier/loads/${tripId}/eway/invoices/${invoiceId}/generate`, body);
export const ewbList = async (c: Client, tripId: string) => {
  const res = await c.get(`/carrier/loads/${tripId}/eway`);
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
};
export const norm = (n: string) => n.replace(/[\s-]+/g, '').toUpperCase();

/** A POST with extra headers (the asUser client has none): used for the x-ewb-mock-fail switch. */
export async function postWith(request: APIRequestContext, user: { email: string; password: string }, p: string, data: unknown, headers: Record<string, string>) {
  const token = await apiLogin(request, user);
  return request.post(`${API_URL}${p}`, { headers: { Authorization: `Bearer ${token}`, ...headers }, data });
}

/**
 * Moves an e-way bill's clocks in the TEST database so the time windows can be tested without waiting.
 * Hours are relative to now: `generatedHoursAgo` and `validInHours` (negative = already past).
 */
export function moveClocks(ewbId: string, o: { generatedHoursAgo?: number; validInHours?: number }) {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient({ datasources: { db: { url: process.env.E2E_DB } } });
    const h = (n) => new Date(Date.now() + n * 3600000);
    const data = {};
    if (process.env.GEN_AGO) data.generatedAt = h(-Number(process.env.GEN_AGO));
    if (process.env.VALID_IN) data.validUntil = h(Number(process.env.VALID_IN));
    p.ewayBill.update({ where: { id: process.env.EWB_ID }, data }).then(() => p.$disconnect());
  `;
  execFileSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..', '..', 'backend'),
    env: {
      ...process.env, E2E_DB: testDatabaseUrl(), EWB_ID: ewbId,
      GEN_AGO: o.generatedHoursAgo != null ? String(o.generatedHoursAgo) : '',
      VALID_IN: o.validInHours != null ? String(o.validInHours) : '',
    },
    stdio: 'pipe',
  });
}

export { PUNE };
