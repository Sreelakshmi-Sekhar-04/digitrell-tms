import Link from 'next/link';
import type { DriverTripRow } from '@/types/driver.types';
import { DRIVER_STEP_UI, STEP_TONE } from '@/constants/driver.constants';
import { dateTimeIST } from '@/utils/date.utils';
import { Chip } from '@/components/ui/Chip';

function Body({ t }: { t: DriverTripRow }) {
  const when = t.reportingAt ?? t.pickupDate;
  const todo = DRIVER_STEP_UI[t.nextStep]?.button;
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[15px] font-bold">{t.number}</span>
        <Chip tone={STEP_TONE[t.status] ?? 'neutral'}>{t.statusLabel}</Chip>
      </div>
      <p className="mt-1.5 text-[16px] font-semibold leading-snug">
        {t.from?.city ?? '—'} → {t.to?.city ?? '—'}
      </p>
      <p className="mt-0.5 text-sm text-ink-muted">
        {t.from?.name} to {t.to?.name}
      </p>
      <p className="mt-1.5 text-sm text-ink-soft">
        {t.truckNumber && <span>{t.truckNumber} · </span>}
        {t.deliveredAt
          ? `Delivered ${dateTimeIST(t.deliveredAt)}`
          : when
            ? `Report ${dateTimeIST(when)}`
            : 'Time not set'}
      </p>
      {t.handedOver && (
        <p className="mt-1.5 text-sm font-semibold text-ink-muted">
          Handed over to another driver{t.endedAt ? ` on ${dateTimeIST(t.endedAt)}` : ''}
          {t.endReason ? ` (${t.endReason})` : ''}
        </p>
      )}
      {!t.handedOver && t.endedAt && <p className="mt-1.5 text-sm text-ink-muted">Ended {dateTimeIST(t.endedAt)}</p>}
      {todo && <p className="mt-2 text-sm font-semibold text-brand-dark">To do: {todo}</p>}
    </>
  );
}

/** One trip as a tappable card; trips handed to another driver show but do not open. */
export function TripCard({ t }: { t: DriverTripRow }) {
  const cls = 'block rounded-card border border-line bg-white p-4';
  if (!t.canOpen)
    return (
      <div className={`${cls} bg-[#F7F9F8]`}>
        <Body t={t} />
      </div>
    );
  return (
    <Link
      href={`/driver/trips/${t.id}`}
      className={`${cls} min-h-[44px] hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand`}
    >
      <Body t={t} />
    </Link>
  );
}
