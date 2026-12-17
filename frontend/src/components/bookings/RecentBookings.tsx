'use client';

import { useEffect, useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { Card } from '@/components/ui/Card';
import { dateShort } from '@/utils/date.utils';
import type { RecentBooking } from '@/types/booking.types';

/** How many templates "Show more" lists (the API allows up to 30). */
const MORE = 12;
const METHOD: Record<string, string> = { CONTRACT: 'Contract', BROADCAST: 'Broadcast' };

const goodsOf = (r: RecentBooking) => {
  const m = r.materials?.[0];
  const name = m?.name ?? r.material;
  return [name, m ? `${m.packageQty} ${m.packageUnit.toLowerCase()}` : '', r.weightTonnes ? `${r.weightTonnes} t` : '']
    .filter(Boolean)
    .join(', ');
};

/**
 * "Repeat a previous shipment": compact cards of the last different shipments (cancelled and rejected ones never), a
 * search over all of them, and Show more. Picking one fills a new draft; the original shipment is never changed.
 * The same list and rules as the assistant's Repeat (GET /bookings/recent).
 */
export function RecentBookings({
  recent,
  onRepeat,
  filledFrom,
}: {
  recent: RecentBooking[] | undefined;
  onRepeat: (r: RecentBooking) => void;
  /** What the form was last filled from, said under the list. */
  filledFrom?: string | null;
}) {
  const { truckLabel } = useVehicleTypes();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [more, setMore] = useState(false);
  // Typing waits a moment before asking the server.
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const wide = more || !!query;
  const found = useApi<{ recent: RecentBooking[] }>(
    wide ? `/bookings/recent?${new URLSearchParams({ limit: String(MORE), ...(query ? { q: query } : {}) })}` : null,
  );
  const list = wide ? (found.data?.recent ?? (query ? [] : recent)) : recent;
  const none = !!recent && recent.length === 0;

  return (
    <Card className="p-5">
      <h2 className="mb-2.5 text-base font-semibold">Repeat a previous shipment</h2>
      {none ? (
        <p className="text-sm text-ink-muted">Your recent shipments will appear here, ready to repeat in one click.</p>
      ) : (
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by reference, place or goods"
          aria-label="Search previous shipments"
          data-testid="repeat-search"
          className="mb-2 h-9 w-full rounded-btn border border-line-strong px-3 text-sm"
        />
      )}
      {query && found.data && found.data.recent.length === 0 && (
        <p className="text-sm text-ink-muted">No shipment matches “{query}”.</p>
      )}
      <div className="flex flex-col gap-2">
        {(list ?? []).map((r) => (
          <button
            key={r.id ?? `${r.pickupAddressId}-${r.dropAddressId}-${r.truckType}-${r.material}`}
            type="button"
            data-testid="repeat-card"
            data-number={r.number}
            onClick={() => onRepeat(r)}
            className="min-h-[56px] rounded-btn border border-line px-3 py-2 text-left text-sm hover:border-brand hover:bg-brand-soft"
          >
            <span className="flex items-baseline justify-between gap-2">
              <span className="truncate font-semibold">
                {r.number ? `${r.number} · ` : ''}
                {r.lane}
              </span>
              {(r.times ?? 1) > 1 && <span className="shrink-0 text-xs font-semibold text-brand-dark">{r.times}×</span>}
            </span>
            <span className="mt-0.5 block truncate text-xs text-ink-soft">
              {[truckLabel(r.truckType), r.bodyType, r.sourcingMode ? METHOD[r.sourcingMode] : '', goodsOf(r)]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="mt-0.5 block truncate text-xs text-ink-muted">
              {[`Booked ${dateShort(r.lastBooked)}`, r.carrierName, `${r.pickupName} → ${r.dropName}`].filter(Boolean).join(' · ')}
            </span>
          </button>
        ))}
      </div>
      {!more && !query && !none && (
        <button
          type="button"
          data-testid="repeat-more"
          onClick={() => setMore(true)}
          className="mt-2 text-sm font-semibold text-brand-dark hover:underline"
        >
          Show more
        </button>
      )}
      {filledFrom && (
        <p role="status" data-testid="repeat-filled" className="mt-2 text-xs text-ink-soft">
          {filledFrom}
        </p>
      )}
    </Card>
  );
}
