import type { Lane, Prisma } from '@prisma/client';
import { toNumber } from '../../utils/number.utils';
import type { Candidate } from '../tender/tender.service';
import { toMaterialDtos } from './material.mapper';

/** The ordered offer list as the booking screens show it: the first carrier is offered first. */
export const toCarrierOptions = (candidates: Candidate[]) =>
  candidates.map((c, i) => ({
    id: c.carrierId,
    name: c.carrierName,
    rate: c.rate,
    transitDays: c.transitDays,
    sequence: i + 1,
    offeredFirst: i === 0,
  }));

export const toLaneRef = (lane: Lane | null) =>
  lane ? { id: lane.id, origin: lane.origin, destination: lane.destination, truckType: lane.truckType } : null;

type RecentTrip = Prisma.TripGetPayload<{
  include: { pickupAddress: true; dropAddress: true; materials: true };
}>;

/** One "Repeat a recent shipment" card. */
export const toRecentBooking = (t: RecentTrip) => ({
  pickupAddressId: t.pickupAddressId,
  dropAddressId: t.dropAddressId,
  lane: `${t.pickupAddress!.city} → ${t.dropAddress!.city}`,
  pickupName: t.pickupAddress!.name,
  dropName: t.dropAddress!.name,
  truckType: t.truckType,
  bodyType: t.bodyType,
  material: t.material,
  materials: toMaterialDtos(t.materials),
  oversized: t.oversized,
  weightTonnes: t.weightKg != null ? toNumber(t.weightKg)! / 1000 : null,
  lastBooked: t.createdAt,
  deliveryOrderNo: t.deliveryOrderNo,
});
