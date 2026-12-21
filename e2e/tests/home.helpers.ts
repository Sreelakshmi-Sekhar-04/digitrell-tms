import { expect, type APIRequestContext } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { awardedTrip, deliveredTrip, integration, refs } from './trips.helpers';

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
  return trip;
}

export { deliveredTrip };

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
