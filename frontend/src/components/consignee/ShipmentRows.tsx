import Link from 'next/link';
import { Chip } from '@/components/ui/Chip';
import { CONSIGNEE_STATUS_TONE } from '@/constants/consignee.constants';
import { dateTimeIST } from '@/utils/date.utils';
import type { ConsigneeShipmentRow } from '@/types/consignee.types';

export function StatusChip({ label, testId }: { label: string; testId?: string }) {
  return (
    <span data-testid={testId}>
      <Chip tone={CONSIGNEE_STATUS_TONE[label] ?? 'neutral'}>{label}</Chip>
    </span>
  );
}

/** One shipment as a tappable row; pending receipts get a prominent "Confirm receipt" link. */
export function ShipmentRow({ s }: { s: ConsigneeShipmentRow }) {
  const when = s.deliveredAt
    ? `Delivered ${dateTimeIST(s.deliveredAt)}`
    : s.expectedAt
      ? `Expected ${dateTimeIST(s.expectedAt)}`
      : 'Arrival time not set yet';
  return (
    <li className="flex flex-col gap-2 px-4 py-3.5">
      <Link
        href={`/consignee/shipments/${s.id}`}
        className="flex min-h-[44px] flex-col gap-1 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
      >
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[15px] font-semibold text-ink">{s.number}</span>
          <span className="flex flex-wrap gap-1.5">
            {s.attention && <Chip tone="danger">Needs attention</Chip>}
            <StatusChip label={s.statusLabel} />
          </span>
        </span>
        <span className="text-sm text-ink-soft">
          {s.shipper}
          {s.from && ` · from ${s.from}`}
          {s.material && ` · ${s.material}`}
        </span>
        <span className="text-xs text-ink-muted">
          {when}
          {s.receiptLabel && ` · Your receipt: ${s.receiptLabel}`}
        </span>
      </Link>
      {s.receipt === 'PENDING' && (
        <Link
          href={`/consignee/shipments/${s.id}#receipt`}
          className="inline-flex min-h-[44px] w-full items-center justify-center rounded-btn bg-brand px-[18px] text-sm font-semibold text-white hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:w-auto sm:self-start"
        >
          Confirm receipt
        </Link>
      )}
    </li>
  );
}

export function ShipmentList({ rows, label }: { rows: ConsigneeShipmentRow[]; label: string }) {
  return (
    <ul aria-label={label} className="divide-y divide-line">
      {rows.map((s) => (
        <ShipmentRow key={s.id} s={s} />
      ))}
    </ul>
  );
}
