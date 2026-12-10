import Link from 'next/link';
import { Chip, type Tone } from '@/components/ui/Chip';
import { SectionCard } from '@/components/dashboard/HomeParts';
import type { HomeData, HomeExceptionRow, HomeExceptionType } from '@/types/dashboard.types';

const TONE: Record<HomeExceptionType, Tone> = {
  DELAYED: 'danger',
  MISSED_PICKUP: 'danger',
  NO_TRUCK_DRIVER: 'action',
  NO_TRACKING: 'action',
  MISSING_DOCS: 'neutral',
};

/** Pill words for each type the backend can determine. */
function label(type: HomeExceptionType, r: HomeExceptionRow) {
  switch (type) {
    case 'DELAYED':
      return 'Delayed';
    case 'MISSED_PICKUP':
      return 'Missed pickup';
    case 'NO_TRUCK_DRIVER':
      return 'No truck or driver assigned';
    case 'NO_TRACKING':
      return r.trackingStaleHours != null ? `No tracking update for ${r.trackingStaleHours}h` : 'No tracking update yet';
    case 'MISSING_DOCS':
      return 'Missing documents';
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

/** "26 h" under two days, "2 d 3 h" above. */
const late = (h: number | null) => (h == null ? '—' : h < 48 ? `${Math.round(h)} h` : `${Math.floor(h / 24)} d ${Math.round(h % 24)} h`);

const Pills = ({ r }: { r: HomeExceptionRow }) => (
  <span className="flex flex-wrap gap-1">
    {r.types.map((t) => (
      <Chip key={t} tone={TONE[t]}>
        {label(t, r)}
      </Chip>
    ))}
  </span>
);

/** Top shipments by severity: a compact list, each row a link to the shipment. */
export function ExceptionsCard({ data }: { data: NonNullable<HomeData['exceptions']> }) {
  return (
    <SectionCard
      id="exceptions-title"
      title="Shipment exceptions"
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
          {data.items.slice(0, 5).map((r) => (
            <li key={r.tripId}>
              <Link
                href={`/shipments/${r.tripId}`}
                className="flex min-h-[56px] items-center gap-3 px-4 py-2.5 outline-offset-[-2px] transition hover:bg-[#F6F9F8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="whitespace-nowrap text-[14px] font-bold">{r.number}</span>
                    <Pills r={r} />
                    {r.delayedByHours != null && (
                      <span className="tabular ml-auto whitespace-nowrap text-[13px] font-semibold text-tone-danger">{late(r.delayedByHours)} late</span>
                    )}
                  </span>
                  <span className="truncate text-[12.5px] text-ink-muted">
                    {r.origin ?? '?'} → {r.destination ?? '?'} · {r.carrier ?? 'No carrier'}{eta(r.expectedDelivery) ? ` · due ${eta(r.expectedDelivery)}` : ''}
                  </span>
                </span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="shrink-0 text-ink-muted">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
