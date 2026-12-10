'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { prettyPhone } from '@/utils/format.utils';
import { FIELD_STATUS_TONE } from '@/constants/field.constants';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { ReceiptPanel } from '@/components/consignee/ReceiptPanel';
import type { ConsigneeShipmentDetail } from '@/types/field.types';

/** One incoming shipment: what is coming, where it is, and the consignee's receipt. No rates or internal notes. */
export default function ConsigneeShipmentPage() {
  const { id } = useParams<{ id: string }>();
  const res = useApi<{ shipment: ConsigneeShipmentDetail }>(`/consignee/shipments/${id}`);
  if (res.error)
    return (
      <Card>
        <EmptyState title="Shipment not available" action={<Link href="/consignee/shipments" className="font-semibold text-brand-dark">Back to incoming</Link>}>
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
  const s = res.data.shipment;
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div>
          <Link href="/consignee/shipments" className="text-xs font-semibold text-brand-dark">
            ← Incoming shipments
          </Link>
          <h1 className="text-xl font-bold">{s.number}</h1>
          <p className="text-sm text-ink-muted">From {s.shipper}</p>
        </div>
        <Chip tone={FIELD_STATUS_TONE[s.statusLabel] ?? 'neutral'}>{s.statusLabel}</Chip>
      </div>

      {s.onHold && <Card className="border-[#E9B8B8] bg-tone-danger-bg p-4 text-sm font-semibold text-[#7A1616]">This shipment is held up on the road. The shipper is handling it.</Card>}

      <ReceiptPanel s={s} onDone={res.reload} />

      <Card className="p-4" aria-label="Shipment">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Shipment</h2>
        <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-ink-muted">From</dt>
          <dd>{s.from ?? '—'}</dd>
          <dt className="text-ink-muted">To</dt>
          <dd>{s.to ?? '—'}</dd>
          <dt className="text-ink-muted">Pickup</dt>
          <dd>{s.pickupDate ? dateShort(s.pickupDate) : '—'}</dd>
          <dt className="text-ink-muted">Expected</dt>
          <dd>{s.eta ? dateTimeIST(s.eta) : 'Not yet known'}</dd>
          {s.lrNumber && (
            <>
              <dt className="text-ink-muted">LR</dt>
              <dd>{s.lrNumber}</dd>
            </>
          )}
          {s.carrier && (
            <>
              <dt className="text-ink-muted">Transporter</dt>
              <dd>{s.carrier}</dd>
            </>
          )}
        </dl>
      </Card>

      <Card className="p-4" aria-label="Cargo">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Cargo</h2>
        <ul className="mt-1 text-sm">
          {s.cargo.lines.map((m) => (
            <li key={m.name}>
              {m.name}: {m.packageQty} {m.packageUnit.toLowerCase()}
            </li>
          ))}
        </ul>
        {s.cargo.weightKg && <p className="text-sm">{(s.cargo.weightKg / 1000).toLocaleString('en-IN')} t</p>}
      </Card>

      {s.truck && (
        <Card className="p-4" aria-label="Truck">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Truck</h2>
          <p className="mt-1 text-sm">
            <strong>{s.truck.number}</strong>
            {s.truck.driverName ? ` · ${s.truck.driverName}` : ''}
            {s.truck.driverPhone && (
              <>
                {' '}
                <a className="font-semibold text-brand-dark" href={`tel:${s.truck.driverPhone}`}>
                  {prettyPhone(s.truck.driverPhone)}
                </a>
              </>
            )}
          </p>
          {s.lastLocation && <p className="text-sm">Last seen near {s.lastLocation}</p>}
          {s.driverDelivery && (
            <p className="text-sm">
              Driver marked delivered {dateTimeIST(s.driverDelivery.at)}: {s.driverDelivery.goodQty} good
              {s.driverDelivery.damagedQty ? `, ${s.driverDelivery.damagedQty} damaged` : ''}
            </p>
          )}
        </Card>
      )}

      {s.timeline.length > 0 && (
        <Card className="p-4" aria-label="Updates">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Updates</h2>
          <ol className="mt-2 flex flex-col gap-1.5 text-sm">
            {s.timeline.map((e, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>
                  {e.label}
                  {e.location ? `: ${e.location}` : ''}
                </span>
                <span className="text-ink-muted">{dateTimeIST(e.at)}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </>
  );
}
