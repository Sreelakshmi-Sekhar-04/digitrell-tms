import type { Lane } from '@prisma/client';
import type { Candidate } from '../tender/tender.service';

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
