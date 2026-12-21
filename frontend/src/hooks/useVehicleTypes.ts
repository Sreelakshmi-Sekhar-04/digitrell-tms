'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { TruckTypeOption, VehicleTypes } from '@/types/vehicle.types';

/** Lane truck type meaning "every truck type" (the API's ANY_TRUCK). Lanes only; never on a booking or rate. */
export const ANY_TRUCK = 'ANY';
const ANY_TRUCK_LABEL = 'Any truck type';

// One request per page load, shared by every form that shows the lists.
let cached: VehicleTypes | null = null;
let inflight: Promise<VehicleTypes> | null = null;

/** Truck type and body type master data for dropdowns, from the API (never hard-coded here). */
export function useVehicleTypes() {
  const [data, setData] = useState<VehicleTypes | null>(cached);
  useEffect(() => {
    if (cached) return;
    let live = true;
    inflight ??= api<VehicleTypes>('/vehicle-types')
      .then((r) => (cached = r))
      .finally(() => (inflight = null));
    inflight.then((r) => live && setData(r)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const truckTypes = data?.truckTypes ?? [];
  return {
    loading: !data,
    truckTypes,
    bodyTypes: data?.bodyTypes ?? [],
    /** Chip options: the friendly name, with the capacity as a hint. */
    truckChips: truckTypes.map((t) => ({ value: t.name, label: t.label, hint: t.capacity ?? undefined })),
    /**
     * Chips for an edit form: the current types, plus the record's own value when it is an older type that is
     * no longer offered (shown as "<value> (old type)"), so editing does not blank it.
     */
    truckChipsFor: (current?: string | null) => {
      const chips: { value: string; label: string; hint?: string }[] = truckTypes.map((t) => ({
        value: t.name,
        label: t.label,
        hint: t.capacity ?? undefined,
      }));
      if (current && data && !truckTypes.some((t) => t.name === current))
        chips.push({ value: current, label: `${current} (old type)` });
      return chips;
    },
    /** Chips for a lane: "Any truck type" first, then the same list as truckChipsFor. */
    laneTruckChipsFor: (current?: string | null) => [
      { value: ANY_TRUCK, label: ANY_TRUCK_LABEL, hint: 'all sizes' },
      ...truckTypes.map((t) => ({ value: t.name, label: t.label, hint: t.capacity ?? undefined })),
      ...(current && current !== ANY_TRUCK && data && !truckTypes.some((t) => t.name === current)
        ? [{ value: current, label: `${current} (old type)` }]
        : []),
    ],
    /** Display name for a stored truck type value (falls back to the value itself). */
    truckLabel: (name: string | null | undefined) =>
      name === ANY_TRUCK ? ANY_TRUCK_LABEL : (truckTypes.find((t) => t.name === name)?.label ?? name ?? ''),
  };
}

/** Text for a select option: "32 ft MXL (15–18 T)". */
export const truckOptionText = (t: TruckTypeOption) => (t.capacity ? `${t.label} (${t.capacity})` : t.label);
