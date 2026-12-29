'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { TRIP_STATUS_UI } from '@/components/ui/Chip';
import type { TripListRes } from '@/types/trip.types';
import type { LoadSummary } from '@/types/carrier.types';
import type { SearchShipment } from '@/types/search.types';

const lane = (a: string | null, b: string | null) => `${a ?? '—'} → ${b ?? '—'}`;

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
