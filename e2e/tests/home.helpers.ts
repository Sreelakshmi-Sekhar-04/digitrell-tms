import { expect, type APIRequestContext } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { dbJson } from './fleet.helpers';
import { awardedTrip, deliveredTrip, integration, ownLane, refs } from './trips.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;
type Refs = Awaited<ReturnType<typeof refs>>;

export const HOURS = 3600_000;

/** What the Home counts say about a shipment's live position (see backend trips/trip-attention.ts). */
export type Position = 'moving' | 'at_risk' | 'delayed';
/** Hours from now to the promised ETA that puts a loaded trip in each position (at risk = due within 6 h). */
const ETA_IN_HOURS: Record<Position, number> = { moving: 30, at_risk: 3, delayed: -3 };

/** An awarded trip that is loaded and on the road with its promised ETA set for the wanted position. */
export async function tripOnTheRoad(request: APIRequestContext, client: Client, r: Refs, position: Position) {
  const trip = await awardedTrip(request, client, r);
  expect((await integration.truck(request, trip.number)).status()).toBe(200);
  const eta = new Date(Date.now() + ETA_IN_HOURS[position] * HOURS).toISOString();
  expect((await integration.event(request, trip.number, 'LOADED', { eta })).status()).toBe(200);
  // The shipper's delivery time is what a trip is late against; a time that has passed cannot be booked, so set it here.
  dbJson(`await p.trip.update({ where: { id: '${trip.id}' }, data: { promisedEta: new Date('${eta}') } }); out(1);`);
  return trip;
}

export { deliveredTrip };

/**
 * A shipper company of its own, with the named seeded carriers in its list. Home shows only the most urgent decisions
 * (longest waiting first), so what a test creates for a seeded company can be pushed off by other specs' leftovers.
 * The logistics head gets Anita's password and approval limit.
 */
export function freshShipper(carrierNames: string[] = []) {
  const tag = uniq();
  const user = { email: `head.${tag}@fresh.test`, password: USERS.shipperHead.password, name: `Nila ${tag}`, company: `Fresh Foods ${tag}` };
  const carrierIds = dbJson<string[]>(
    `const a = await p.user.findUnique({ where: { email: '${USERS.shipperHead.email}' } });
     const c = await p.company.create({ data: { name: '${user.company}', type: 'SHIPPER' } });
     await p.user.create({ data: { companyId: c.id, name: '${user.name}', email: '${user.email}', role: a.role, roles: a.roles, passwordHash: a.passwordHash, approvalLimit: a.approvalLimit } });
     const ids = [];
     for (const name of ${JSON.stringify(carrierNames).replace(/"/g, "'")}) {
       const carrier = await p.company.findFirst({ where: { name, type: 'CARRIER' } });
       await p.shipperCarrier.create({ data: { shipperId: c.id, carrierId: carrier.id } });
       ids.push(carrier.id);
     }
     out(ids);`,
  );
  return { user, carrierIds };
}

/** A fresh shipper with addresses, a lane and an approved carrier, but no shipment yet: three of five setup steps done. */
export async function setUpShipper(request: APIRequestContext) {
  const { user } = freshShipper();
  await ownLane(await asUser(request, user), 1);
  return user;
}

export type HomeToday = {
  inTransit: number; movingAsExpected: number; toAward: number; toAwardClosingToday: number; arrivingToday: number; deliveredToday: number; delayed: number; atRisk: number; podsPending: number;
};
export type HomeResponse = {
  firstTime: boolean;
  today: HomeToday | null;
  exceptions: { total: number; items: { tripId: string; number: string; types: string[]; delayedByHours: number | null }[] } | null;
  decisions: unknown;
  activity: unknown[] | null;
  errors: Record<string, string>;
};

export async function homeOf(client: Client): Promise<HomeResponse> {
  const res = await client.get('/insights/home');
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}

export type ListedTrip = { id: string; number: string; status: string };

/** Every shipment of a Home view, read page by page. */
export async function tripsInView(client: Client, view: string) {
  const all: ListedTrip[] = [];
  let total = 0;
  for (let page = 1; ; page++) {
    const res = await client.get(`/trips?view=${view}&page=${page}`);
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as { trips: ListedTrip[]; total: number; pageSize: number };
    total = body.total;
    all.push(...body.trips);
    if (all.length >= body.total || body.trips.length === 0) break;
  }
  return { total, trips: all };
}

export { USERS };
