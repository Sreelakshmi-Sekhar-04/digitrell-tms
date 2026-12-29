'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { TRIP_STATUS_UI } from '@/components/ui/Chip';
import type { TripListRes } from '@/types/trip.types';
import type { Driver, LoadSummary, Truck } from '@/types/carrier.types';
import type { SearchShipment } from '@/types/search.types';

const lane = (a: string | null, b: string | null) => `${a ?? '—'} → ${b ?? '—'}`;

const squash = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();

export interface FleetHit {
  href: string;
  number: string;
  kind: 'Truck' | 'Driver';
  note: string;
}

/**
 * The carrier's own trucks (by number) and drivers (by mobile) matching what is typed, up to 4. Asked only once three
 * or more digits or letters with a digit are typed, so a city or shipper search costs nothing extra.
 */
export function useFleetSearch(query: string, carrier: boolean) {
  const [result, setResult] = useState<{ q: string; hits: FleetHit[] }>({ q: '', hits: [] });
  const q = squash(query);
  const wanted = carrier && q.length >= 3 && /\d/.test(q);
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    const t = window.setTimeout(async () => {
      try {
        const [{ trucks }, { drivers }] = await Promise.all([
          api<{ trucks: Truck[] }>('/carrier/trucks?includeInactive=false'),
          api<{ drivers: Driver[] }>('/carrier/drivers?includeInactive=false'),
        ]);
        const hits: FleetHit[] = [
          ...trucks
            .filter((x) => squash(x.number).includes(q))
            .map((x) => ({ href: `/carrier/fleet?tab=trucks&open=${x.id}`, number: x.number, kind: 'Truck' as const, note: x.make ?? '' })),
          ...(/^\d{4,}$/.test(q) ? drivers : [])
            .filter((x) => squash(x.phone ?? '').includes(q))
            .map((x) => ({ href: `/carrier/fleet?tab=drivers&open=${x.id}`, number: x.phone ?? '', kind: 'Driver' as const, note: x.name })),
        ];
        if (alive) setResult({ q, hits: hits.slice(0, 4) });
      } catch {
        /* shipments and pages still show */
      }
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [q, wanted]);
  return wanted && result.q === q ? result.hits : [];
}

/** Up to 6 shipments matching what is typed (debounced 200ms). */
export function useQuickSearch(query: string, carrier: boolean) {
  const [result, setResult] = useState<{ q: string; rows: SearchShipment[] }>({ q: '', rows: [] });
  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    let alive = true;
    const t = window.setTimeout(async () => {
      try {
        const rows: SearchShipment[] = carrier
          ? (await api<{ loads: LoadSummary[] }>(`/carrier/loads?group=all&q=${encodeURIComponent(q)}`)).loads.map((l) => ({
              href: `/carrier/shipments/${l.id}`,
              number: l.number,
              lane: lane(l.origin, l.destination),
              status: l.label,
              tone: l.tone,
            }))
          : (await api<TripListRes>(`/trips?tab=all&q=${encodeURIComponent(q)}&days=0&page=1`)).trips.map((s) => ({
              href: `/shipments/${s.id}`,
              number: s.number,
              lane: lane(s.origin, s.destination),
              status: TRIP_STATUS_UI[s.status]?.label ?? s.status,
              tone: TRIP_STATUS_UI[s.status]?.tone ?? 'neutral',
            }));
        if (alive) setResult({ q, rows: rows.slice(0, 6) });
      } catch {
        /* the list page still works with Enter */
      }
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [q, carrier]);
  return { rows: q ? result.rows : [], pending: !!q && result.q !== q };
}
