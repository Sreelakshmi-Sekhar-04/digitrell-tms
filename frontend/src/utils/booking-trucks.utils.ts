/** Truck types to suggest for a booking method and route, from the route availability. Shared by the booking page and the chat. */
import type { FleetState, RouteAvailabilityData } from '@/types/booking.types';

export interface SuggestedTruck {
  truckType: string;
  /** "15–18 T"; null when the master gives no figure. */
  capacity: string | null;
  /** Carriers that run this type on the route: contract holders for Contract, everyone who can be asked for Broadcast. */
  carriers: number;
  /** Free trucks recorded on the day looked at. */
  freeTrucks: number;
  /** Carriers whose free trucks are not known: no load accepted from this shipper yet, or no trucks recorded. */
  unknownFleet: number;
  /** Lowest contract rate for this type on the route; null when none is on contract. */
  rateFrom: number | null;
  fleet: FleetState;
}

const RANK: Record<FleetState, number> = { FREE: 0, UNKNOWN: 1, NONE_FREE: 2, NO_TRUCK: 3 };

/**
 * One row per truck type that can be booked on the route. Types with a free truck come first, then those whose carriers
 * free trucks are not known, then the rest. A type nobody has free is still offered: the carrier confirms the truck after accepting.
 */
export function suggestTrucks(data: RouteAvailabilityData | null): SuggestedTruck[] {
  if (!data?.ready) return [];
  // For Contract, nothing is ticked yet when trucks are suggested: contract holders come as `otherContracts`.
  const rows = data.mode === 'CONTRACT' ? [...data.carriers, ...data.otherContracts] : data.carriers;
  const byType = new Map<string, SuggestedTruck>();
  for (const carrier of rows)
    for (const t of carrier.trucks) {
      const s = byType.get(t.truckType) ?? {
        truckType: t.truckType,
        capacity: t.capacity,
        carriers: 0,
        freeTrucks: 0,
        unknownFleet: 0,
        rateFrom: null,
        fleet: t.fleet,
      };
      s.carriers += 1;
      s.freeTrucks += t.freeCount ?? 0;
      if (t.fleet === 'UNKNOWN') s.unknownFleet += 1;
      if (t.rate !== null) s.rateFrom = s.rateFrom === null ? t.rate : Math.min(s.rateFrom, t.rate);
      if (RANK[t.fleet] < RANK[s.fleet]) s.fleet = t.fleet;
      byType.set(t.truckType, s);
    }
  return [...byType.values()].sort(
    (a, b) => RANK[a.fleet] - RANK[b.fleet] || b.freeTrucks - a.freeTrucks || b.carriers - a.carriers || a.truckType.localeCompare(b.truckType),
  );
}

/** "3 free today" / "Carrier confirms the truck" / "None free on 17 Dec": the state line of a suggested truck. `when` comes from onDay(). */
export function suggestedFleetText(t: SuggestedTruck, when: string): string {
  if (t.fleet === 'FREE') return `${t.freeTrucks} free ${when}`;
  if (t.fleet === 'UNKNOWN') return 'Carrier confirms the truck';
  return `None free ${when}`;
}
