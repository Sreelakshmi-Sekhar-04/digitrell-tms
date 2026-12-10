'use client';

import Link from 'next/link';
import { Chip } from '@/components/ui/Chip';
import { Card, EmptyState } from '@/components/ui/Card';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { FIELD_STATUS_TONE } from '@/constants/field.constants';
import type { ConsigneeShipmentCard } from '@/types/field.types';

/** Shipment cards of the consignee app. */
export function ShipmentList({ items, empty, label }: { items: ConsigneeShipmentCard[]; empty: string; label: string }) {
  if (!items.length)
    return (
      <Card>
        <EmptyState title={empty} />
      </Card>
    );
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {items.map((s) => (
        <li key={s.id}>
          <Link href={`/consignee/shipments/${s.id}`} className="block rounded-card border border-line bg-white p-4 hover:border-brand">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{s.number}</span>
              <Chip tone={s.bucket === 'EXCEPTION' ? 'danger' : s.bucket === 'PENDING_CONFIRMATION' ? 'action' : FIELD_STATUS_TONE[s.statusLabel] ?? 'neutral'}>
                {s.bucket === 'PENDING_CONFIRMATION' ? 'Confirm receipt' : s.confirmed ? (s.decision === 'REJECTED' ? 'Rejected' : 'Received') : s.statusLabel}
              </Chip>
            </div>
            <p className="mt-1 text-sm">From {s.from ?? '—'}</p>
            <p className="text-xs text-ink-muted">
              {s.material ?? ''}
              {s.eta ? ` · ETA ${dateTimeIST(s.eta)}` : s.pickupDate ? ` · Pickup ${dateShort(s.pickupDate)}` : ''}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
