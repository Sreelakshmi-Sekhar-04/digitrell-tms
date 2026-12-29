'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/hooks/useApi';
import type { LoadSummary } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { SectionCard } from '@/components/dashboard/HomeParts';
import { TripStepDialog } from '@/components/carrier/road/TripStepDialog';

const ROWS = 5;
const due = (l: LoadSummary) => l.reportingAt ?? l.pickupDate ?? '9999';

/**
 * Home: running trips whose next step can be recorded here. Trucks still to be loaded come first, earliest pickup
 * first (so today's are on top), then the trips on the road. Hidden when there are none.
 */
export function TripsToUpdate({ onChanged }: { onChanged: () => void }) {
  const res = useApi<{ loads: LoadSummary[] }>('/carrier/loads?group=transit');
  const [open, setOpen] = useState<string | null>(null);
  const all = (res.data?.loads ?? []).filter((l) => l.panel === 'ready' || l.panel === 'transit');
  const rows = [...all]
    .sort((a, b) => Number(a.panel !== 'ready') - Number(b.panel !== 'ready') || due(a).localeCompare(due(b)))
    .slice(0, ROWS);
  const changed = () => {
    res.reload();
    onChanged();
  };

  return (
    <>
      {rows.length > 0 && (
        <SectionCard id="trips-title" title="Trips to update" subtitle="Record the next step as the truck moves">
          <ul className="divide-y divide-line-faint">
            {rows.map((l) => (
              <li key={l.id} data-testid="trip-update-row" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-2.5">
                <div className="min-w-0 flex-1 basis-60">
                  <Link href={`/carrier/shipments/${l.id}`} className="block break-words text-base font-semibold hover:underline">
                    {l.number} {l.origin} → {l.destination}
                  </Link>
                  <span className="block break-words text-xs text-ink-muted">{l.nextStep}</span>
                </div>
                <Button size="sm" variant="secondary" aria-label={`Update trip ${l.number}`} onClick={() => setOpen(l.id)}>
                  Update trip
                </Button>
              </li>
            ))}
          </ul>
          {all.length > ROWS && (
            <Link href="/carrier/shipments?tab=transit" className="inline-flex min-h-[44px] items-center px-4 text-sm font-semibold text-brand-dark hover:underline">
              View all {all.length} trips
            </Link>
          )}
        </SectionCard>
      )}
      {open && <TripStepDialog loadId={open} onClose={() => setOpen(null)} onChanged={changed} />}
    </>
  );
}
