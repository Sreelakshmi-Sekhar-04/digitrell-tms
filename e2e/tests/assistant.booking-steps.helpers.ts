import type { APIRequestContext } from '@playwright/test';
import { USERS, asUser, expect, uniq } from './helpers';
import { LANE_A, LANE_B, beginBooking, openChat } from './assistant.simple.helpers';

/**
 * Shared steps for the booking in the assistant. The screens are the simple flow (assistant.simple.helpers.ts): Book a
 * shipment, the mode choice, one trip form (route, date and slot, goods and weight; the first truck that fits is assigned), then the
 * review card. This file adds the opening step and the API side: own cities, carriers and contracts made for one test, and the
 * suggested trucks as the route-availability API gives them.
 */
export { LANE_A, LANE_B };
export {
  bookToCard, card, cardLine, changeTruck, chooseMode, confirmCard, fillTrip, lastReply, modeChoice, replies, shot, skipHistory, tripForm, type,
} from './assistant.simple.helpers';

/** Logs in, opens the assistant, clicks Book a shipment and stops at the mode choice (past the history message, if any). */
export async function openBooking(page: import('@playwright/test').Page, user: { email: string; password: string } = USERS.shipperHead) {
  await openChat(page, user);
  await beginBooking(page);
}

/** Trips of Anita's company carrying this reference (by the API, the way the shipments list finds them). */
export async function tripsWithRef(request: import('@playwright/test').APIRequestContext, ref: string) {
  const api = await asUser(request, USERS.shipperHead);
  const res = (await (await api.get(`/trips?days=0&q=${encodeURIComponent(ref)}`)).json()) as {
    total: number;
    trips: { id: string; number: string; reference?: string | null }[];
  };
  return res;
}

// ---------- own data: cities, carriers and contracts made for one test, so counts never depend on other specs ----------

const letters = () => Array.from({ length: 7 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
const mobile = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

/** Own pickup, drop and a third city (all new), plus helpers to make carriers and rate cards on them. */
export async function ownRoute(request: import('@playwright/test').APIRequestContext) {
  const anita = await asUser(request, USERS.shipperHead);
  const o = cap(letters());
  const d = cap(letters());
  const other = cap(letters());
  const addr = async (name: string, city: string, kind: string) =>
    (await (await anita.post('/addresses', { name: `${name} ${uniq()}`, city, line1: 'Test road', kind })).json()).address as { id: string; name: string; city: string };
  const pickup = await addr('Own pickup', o, 'PICKUP');
  const drop = await addr('Own drop', d, 'DROP');
  const otherDrop = await addr('Own other drop', other, 'DROP');
  const carrier = async (label: string) => (await (await anita.post('/carriers', { name: `${label} ${uniq()}`, phone: mobile() })).json()).carrier as { id: string; name: string };
  const card = async (carrierId: string, lines: Record<string, unknown>[], over: Record<string, unknown> = {}) => {
    const res = await anita.put(`/rate-cards/${carrierId}`, { lines, ...over });
    expect([200, 201], await res.text()).toContain(res.status());
  };
  const line = (rate: number, truckType = '32ft MXL', destination = d) => ({ origin: o, destination, truckType, rate, transitDays: 2 });
  const label = (a: { name: string; city: string }) => `${a.name}, ${a.city}`;
  return { anita, o, d, other, pickup, drop, otherDrop, carrier, card, line, label };
}

/** Today plus n days in India, as yyyy-mm-dd (the booking's own calendar). */
export const dayIn = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

/** The same ids and names the route-availability API gives for a method and route: [truck type, carriers, free trucks, carriers named] by type. */
export type Suggested = Map<string, { carriers: number; free: number }>;
export async function apiSuggested(
  anita: Awaited<ReturnType<typeof asUser>>,
  mode: 'CONTRACT' | 'BROADCAST',
  pickupId: string,
  dropId: string,
  date?: string,
): Promise<Suggested> {
  const q = new URLSearchParams({ mode, pickupAddressId: pickupId, dropAddressId: dropId });
  if (date) q.set('pickupDate', date);
  const res = await anita.get(`/bookings/route-availability?${q}`);
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as { carriers: { trucks: { truckType: string; freeCount: number | null }[] }[]; otherContracts: { trucks: { truckType: string; freeCount: number | null }[] }[] };
  const rows = mode === 'CONTRACT' ? [...body.carriers, ...body.otherContracts] : body.carriers;
  const out: Suggested = new Map();
  for (const c of rows)
    for (const t of c.trucks) {
      const e = out.get(t.truckType) ?? { carriers: 0, free: 0 };
      e.carriers += 1;
      e.free += t.freeCount ?? 0;
      out.set(t.truckType, e);
    }
  return out;
}

/**
 * Own data on a route nobody else uses. From o to d: Alpha 32ft MXL; Bravo 32ft MXL and 19ft; Charlie 19ft (all contracts);
 * Laneonly 32ft SXL (a lane carrier, no contract). From o to `other`: only Bravo, 32ft MXL. So the trucks differ by method and by route.
 */
export async function world(request: APIRequestContext) {
  const r = await ownRoute(request);
  const a = await r.carrier('Alpha');
  const b = await r.carrier('Bravo');
  const c = await r.carrier('Charlie');
  const l = await r.carrier('Laneonly');
  await r.card(a.id, [r.line(30000)]);
  await r.card(b.id, [r.line(32000), r.line(27000, '19ft'), r.line(26000, '32ft MXL', r.other)]);
  await r.card(c.id, [r.line(25000, '19ft')]);
  const lane = await r.anita.post('/lanes', { origin: r.o, destination: r.d, truckType: '32ft SXL', carrierIds: [l.id] });
  expect(lane.status(), await lane.text()).toBe(201);
  return { ...r, a, b, c, l, from: r.label(r.pickup), to: r.label(r.drop), toOther: r.label(r.otherDrop) };
}

