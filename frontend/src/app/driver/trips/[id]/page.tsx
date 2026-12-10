'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { prettyPhone } from '@/utils/format.utils';
import { FIELD_STATUS_TONE, DRIVER_STEP_LIST } from '@/constants/field.constants';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { DriverActionPanel } from '@/components/driver/DriverActionPanel';
import { ReportProblemForm } from '@/components/driver/ReportProblemForm';
import type { DriverTripDetail } from '@/types/field.types';

const Tel = ({ phone }: { phone: string | null }) =>
  phone ? (
    <a href={`tel:${phone}`} className="font-semibold text-brand-dark">
      {prettyPhone(phone)}
    </a>
  ) : null;

/** One trip in the driver app: where to go, who to call, what to carry, and the next step. No rates are shown. */
export default function DriverTripPage() {
  const { id } = useParams<{ id: string }>();
  const res = useApi<{ trip: DriverTripDetail }>(`/driver/trips/${id}`);
  if (res.error)
    return (
      <Card>
        <EmptyState title="Trip not available" action={<Link href="/driver/trips" className="font-semibold text-brand-dark">Back to my trips</Link>}>
          {res.error}
        </EmptyState>
      </Card>
    );
  if (!res.data)
    return (
      <Card className="p-4">
        <Skeleton lines={5} />
      </Card>
    );
  const t = res.data.trip;
  const reportable = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD', 'DELIVERED'].includes(t.status);
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div>
          <Link href="/driver/trips" className="text-xs font-semibold text-brand-dark">
            ← My trips
          </Link>
          <h1 className="text-xl font-bold">{t.number}</h1>
          <p className="text-sm text-ink-muted">
            {t.pickup?.city} → {t.drop?.city} · {t.shipper}
          </p>
        </div>
        <Chip tone={FIELD_STATUS_TONE[t.statusLabel] ?? 'neutral'}>{t.statusLabel}</Chip>
      </div>

      <DriverActionPanel trip={t} onDone={res.reload} />

      <Card className="p-4" aria-label="Pickup">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Pickup</h2>
        <p className="mt-1 font-semibold">{t.pickup?.name}</p>
        <p className="text-sm">{t.pickup?.line1}, {t.pickup?.city}</p>
        <p className="text-sm">
          {t.reportingAt ? `Report by ${dateTimeIST(t.reportingAt)}` : t.pickupDate ? `Pickup ${dateShort(t.pickupDate)}` : ''}
        </p>
        {t.pickup?.contactName && (
          <p className="text-sm">
            {t.pickup.contactName} <Tel phone={t.pickup.contactPhone} />
          </p>
        )}
      </Card>

      <Card className="p-4" aria-label="Delivery">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Delivery</h2>
        <p className="mt-1 font-semibold">{t.consignee?.name ?? t.drop?.name}</p>
        <p className="text-sm">{t.consignee?.address ?? `${t.drop?.line1}, ${t.drop?.city}`}</p>
        {t.eta && <p className="text-sm">ETA {dateTimeIST(t.eta)}</p>}
        {t.consignee ? (
          <p className="text-sm">
            {t.consignee.contactName ?? 'Receiver'} <Tel phone={t.consignee.mobile} />
            {t.consignee.altPhone && <> · <Tel phone={t.consignee.altPhone} /></>}
          </p>
        ) : (
          t.drop?.contactName && (
            <p className="text-sm">
              {t.drop.contactName} <Tel phone={t.drop.contactPhone} />
            </p>
          )
        )}
      </Card>

      <Card className="p-4" aria-label="Cargo and vehicle">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Cargo and vehicle</h2>
        <ul className="mt-1 text-sm">
          {t.cargo.lines.map((m) => (
            <li key={m.name}>
              {m.name}: {m.packageQty} {m.packageUnit.toLowerCase()}
            </li>
          ))}
        </ul>
        <p className="text-sm">
          {t.cargo.weightKg ? `${(t.cargo.weightKg / 1000).toLocaleString('en-IN')} t` : ''}
          {t.cargo.oversized ? ' · Oversized' : ''}
        </p>
        <p className="mt-1 text-sm">
          Truck <strong>{t.truckNumber ?? '—'}</strong> {t.truckType ? `(${t.truckType}${t.bodyType ? `, ${t.bodyType}` : ''})` : ''}
        </p>
        {t.lrNumber && <p className="text-sm">LR {t.lrNumber}</p>}
      </Card>

      {t.instructions.length > 0 && (
        <Card className="p-4" aria-label="Instructions">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Instructions</h2>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {t.instructions.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-4" aria-label="Trip steps">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Steps</h2>
        <ol className="mt-2 flex flex-col gap-1.5 text-sm">
          {DRIVER_STEP_LIST.map((s) => {
            const at = t.steps[s.key as keyof DriverTripDetail['steps']];
            return (
              <li key={s.key} className="flex justify-between gap-2">
                <span className={at ? 'font-semibold' : 'text-ink-muted'}>
                  {at ? '✓ ' : '○ '}
                  {s.label}
                </span>
                <span className="text-ink-muted">{at ? dateTimeIST(at) : ''}</span>
              </li>
            );
          })}
        </ol>
      </Card>

      {t.reports.length > 0 && (
        <Card className="p-4" aria-label="Your reports">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Your reports</h2>
          <ul className="mt-2 flex flex-col gap-2 text-sm">
            {t.reports.map((r) => (
              <li key={r.id}>
                <strong>{r.kindLabel}</strong>: {r.description}
                <span className="block text-xs text-ink-muted">
                  {dateTimeIST(r.reportedAt)} · {r.status === 'ACKNOWLEDGED' ? 'Seen by dispatcher' : 'Sent'}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {reportable && <ReportProblemForm tripId={t.id} onDone={res.reload} />}
    </>
  );
}
