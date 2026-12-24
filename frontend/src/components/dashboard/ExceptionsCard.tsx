'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { ago } from '@/utils/date.utils';
import { Chip, type Tone } from '@/components/ui/Chip';
import { SectionCard } from '@/components/dashboard/HomeParts';
import type { HomeData, HomeExceptionRow, HomeExceptionType } from '@/types/dashboard.types';

const TONE: Record<HomeExceptionType, Tone> = {
  DELAYED: 'danger',
  MISSED_PICKUP: 'danger',
  NO_TRUCK_DRIVER: 'action',
  NO_TRACKING: 'action',
  MISSING_DOCS: 'neutral',
  EWB_EXPIRING: 'action',
};

/** Plain-language status for each type the backend can determine. */
function label(type: HomeExceptionType, r: HomeExceptionRow) {
  switch (type) {
    case 'DELAYED':
      return 'Running late';
    case 'MISSED_PICKUP':
      return 'Pickup missed';
    case 'NO_TRUCK_DRIVER':
      return 'Truck not assigned';
    case 'NO_TRACKING':
      return r.trackingStaleHours != null ? `No tracking update for ${r.trackingStaleHours}h` : 'No tracking update yet';
    case 'MISSING_DOCS':
      return 'Missing documents';
    case 'EWB_EXPIRING':
      return 'E-way bill expiring';
  }
}

const eta = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Kolkata',
      })
    : '';

const etaTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });

/** "26 h" under two days, "2 d 3 h" above. */
const late = (h: number | null) => (h == null ? '—' : h < 48 ? `${Math.round(h)} h` : `${Math.floor(h / 24)} d ${Math.round(h % 24)} h`);

/** One sentence per type, built only from fields the row already has. */
function sentence(type: HomeExceptionType, r: HomeExceptionRow): string {
  switch (type) {
    case 'DELAYED':
      return r.expectedDelivery ? `Was due ${eta(r.expectedDelivery)}.` : 'It is past its expected delivery time.';
    case 'MISSED_PICKUP':
      return `The pickup${r.origin ? ` at ${r.origin}` : ''} did not happen on time.`;
    case 'NO_TRUCK_DRIVER':
      return `${r.origin ? `Pickup at ${r.origin}; the` : 'The'} carrier hasn't assigned a truck and driver yet.`;
    case 'NO_TRACKING':
      return r.trackingStaleHours != null ? `No location update for ${r.trackingStaleHours} hours.` : 'No location update has come in yet.';
    case 'EWB_EXPIRING':
      return r.ewbValidUntil ? `The e-way bill is valid until ${eta(r.ewbValidUntil)}. The carrier can extend it.` : 'The e-way bill is about to expire.';
    case 'MISSING_DOCS':
      return r.missingDocs.length ? `Missing: ${r.missingDocs.join(', ')}.` : 'Some documents are missing.';
  }
}

const rowBtn =
  'inline-flex min-h-[36px] items-center justify-center rounded-lg border border-line-strong bg-white px-3 text-[12.5px] font-semibold text-ink hover:bg-[#F1F5F4]';

/**
 * Shipments that may not arrive on time: status in plain words, one sentence on what is wrong, and on the right
 * the urgency (red when late, amber when not yet late). "Remind carrier" uses the existing remind endpoint and is
 * offered only where the carrier owes a truck and driver; every row links to the shipment.
 */
export function ExceptionsCard({ data }: { data: NonNullable<HomeData['exceptions']> }) {
  const toast = useToast();
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reminded, setReminded] = useState<Set<string>>(new Set());

  const remind = async (r: HomeExceptionRow) => {
    setBusy(r.tripId);
    try {
      await api(`/insights/trips/${r.tripId}/remind-carrier`, { method: 'POST' });
      setReminded((s) => new Set(s).add(r.tripId));
      setAsking(null);
      toast({ tone: 'success', title: `${r.carrier} reminded about ${r.number}.` });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof ApiError ? err.body.message : 'Could not send the reminder.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <SectionCard
      id="exceptions-title"
      title="Shipment exceptions"
      subtitle="Shipments that may not arrive on time"
      footer={
        data.total > 0 ? (
          <Link href="/shipments?view=exceptions" className="inline-flex min-h-[44px] items-center gap-1 text-[13.5px] font-semibold text-brand-dark hover:underline">
            View all ({data.total})
            <span aria-hidden="true">→</span>
          </Link>
        ) : undefined
      }
    >
      {data.items.length === 0 ? (
        <p className="px-4 py-5 text-[13.5px] text-ink-muted">
          All shipments are progressing without reported exceptions.
        </p>
      ) : (
        <ul className="divide-y divide-line-faint">
          {data.items.slice(0, 5).map((r) => {
            const isLate = r.types.includes('DELAYED') || r.types.includes('MISSED_PICKUP');
            const canRemind = r.types.includes('NO_TRUCK_DRIVER') && !!r.carrier;
            return (
              <li key={r.tripId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 hover:bg-[#F6F9F8]">
                <Link href={`/shipments/${r.tripId}`} className="min-w-0 flex-1 basis-[240px] outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="whitespace-nowrap text-[14px] font-bold">{r.number}</span>
                    {r.types.map((t) => (
                      <Chip key={t} tone={TONE[t]}>
                        {label(t, r)}
                      </Chip>
                    ))}
                  </span>
                  <span className="mt-1 block truncate text-[12.5px] text-ink-muted">
                    {r.origin ?? '?'} → {r.destination ?? '?'} · {r.carrier ?? 'No carrier'}
                  </span>
                  <span className="mt-1 block text-[13px] leading-snug text-ink-soft">{r.types.map((t) => sentence(t, r)).join(' ')}</span>
                  <span className={`mt-1 block text-[12.5px] leading-snug ${r.carrierReason ? 'text-ink-soft' : 'text-ink-muted'}`}>
                    {r.carrierReason ? `${r.carrierReason.source === 'PROBLEM' ? '' : 'Carrier: '}${r.carrierReason.text}${r.carrierReason.eta ? ` · new ETA ${etaTime(r.carrierReason.eta)}` : ''} · ${ago(r.carrierReason.createdAt)} ago` : 'No reason from the carrier yet'}
                  </span>
                </Link>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  {r.delayedByHours != null ? (
                    <span className="tabular text-[13px] font-semibold text-tone-danger">{late(r.delayedByHours)} late</span>
                  ) : r.expectedDelivery ? (
                    <span className={`tabular text-[13px] font-semibold ${isLate ? 'text-tone-danger' : 'text-tone-action'}`}>
                      Due {eta(r.expectedDelivery)}
                    </span>
                  ) : null}
                  {canRemind &&
                    (reminded.has(r.tripId) ? (
                      <span className="text-[12.5px] font-semibold text-tone-success">✓ Carrier reminded</span>
                    ) : asking === r.tripId ? (
                      <span className="flex items-center gap-2">
                        <Button size="sm" loading={busy === r.tripId} onClick={() => remind(r)}>
                          Send reminder
                        </Button>
                        <button type="button" onClick={() => setAsking(null)} className="text-[12.5px] font-semibold text-ink-muted hover:underline">
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button type="button" className={rowBtn} onClick={() => setAsking(r.tripId)}>
                        Remind carrier
                      </button>
                    ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
