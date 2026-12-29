import { execSync } from 'child_process';
import path from 'path';
import type { APIRequestContext } from '@playwright/test';
import { testDatabaseUrl } from '../test-env';
import { USERS, asUser } from './helpers';
import { bookMode, carrierAccepts, integration, refs } from './trips.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;

/** Runs a few lines against the test database with the Prisma client (for times and rows no API can make). */
export const db = (code: string) =>
  execSync(`node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code.replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}})().finally(()=>p.$disconnect())"`, {
    cwd: path.join(__dirname, '..', '..', 'backend'),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString();

/**
 * A contract shipment given to a carrier, awarded and with the truck at the pickup (the real events). The truck was due
 * `dueHoursAgo` hours before now, so a positive number is a late arrival (the arrival step is stamped now), a negative one early.
 */
export async function pickedUpTrip(
  request: APIRequestContext,
  client: Client,
  own: { booking: Record<string, unknown> },
  carrierId: string,
  dueHoursAgo: number,
) {
  const r = await refs(client);
  const trip = await bookMode(client, r, 'CONTRACT', { ...own.booking, carrierIds: [carrierId] });
  await carrierAccepts(request, trip.number, carrierId);
  await integration.truck(request, trip.number);
  await integration.event(request, trip.number, 'REACHED_PICKUP');
  db(`await p.trip.update({ where: { number: '${trip.number}' }, data: { reportingAt: new Date(Date.now() - ${dueHoursAgo * 3600_000}) } });`);
  return trip as { id: string; number: string };
}

/** The carrier's record as the booking form shows it (lane-info), for tomorrow's pickup. */
export async function carrierRecord(client: Client, booking: { pickupAddressId: unknown; dropAddressId: unknown }, pickupDate: string, carrierId: string) {
  const q = new URLSearchParams({ pickupAddressId: String(booking.pickupAddressId), dropAddressId: String(booking.dropAddressId), truckType: '19ft', pickupDate });
  const info = (await (await client.get(`/bookings/lane-info?${q}`)).json()) as {
    contract: { carriers: { id: string; rate: number; onTimePct: number | null; onTimeText: string; recommended: boolean; reason: string | null; capacity: null | Record<string, any>; history: null | { shipments: number; warnings: { code: string; text: string }[] } }[]; full: { id: string }[] };
  };
  return { carrier: info.contract.carriers.find((c) => c.id === carrierId), full: info.contract.full.some((c) => c.id === carrierId), info };
}

/** Marks a trip as delivered `lateHours` after its promised ETA (negative = early), the way the road events leave it. */
export function deliveredAt(tripId: string, lateHours: number) {
  db(`const eta = new Date(Date.now() - 2 * 3600000); await p.trip.update({ where: { id: '${tripId}' }, data: { promisedEta: eta, deliveredAt: new Date(eta.getTime() + ${lateHours * 3600_000}) } });`);
}

/** A late pickup for a carrier on ANOTHER shipper's shipment (a row made directly: that shipper never booked on this lane). */
export async function otherShipperLateTrips(carrierId: string, count: number) {
  db(`
    const u = await p.user.findUnique({ where: { email: '${USERS.otherShipper.email}' } });
    for (let i = 0; i < ${count}; i++) {
      const t = await p.trip.create({ data: { shipperId: u.companyId, carrierId: '${carrierId}', status: 'DELIVERED', reportingAt: new Date(Date.now() - 30 * 3600000), deliveredAt: new Date(), promisedEta: new Date(Date.now() - 3600000) } });
      await p.auditLog.create({ data: { tripId: t.id, actor: 'e2e', action: 'TRACK_REACHED_PICKUP', createdAt: new Date(Date.now() - 20 * 3600000) } });
    }
  `);
}
