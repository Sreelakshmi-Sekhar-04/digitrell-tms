'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { Card, Skeleton } from '@/components/ui/Card';
import { ErrorPanel } from '@/components/portal/PortalBits';
import { StatusChip } from '@/components/consignee/ShipmentRows';
import { ReceiptSection } from '@/components/consignee/ReceiptSection';
import {
  CargoSection,
  DeliverySection,
  DocumentsSection,
  DriverSection,
  TimelineSection,
} from '@/components/consignee/ShipmentSections';
import type { ConsigneeShipment } from '@/types/consignee.types';

export default function ConsigneeShipmentPage() {
  const { id } = useParams<{ id: string }>();
  const { data, setData, error, reload } = useApi<{ shipment: ConsigneeShipment }>(`/consignee/shipments/${id}`);
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  if (!data)
    return (
      <Card className="p-5">
        <Skeleton lines={6} />
      </Card>
    );
  const s = data.shipment;
  const update = (shipment: ConsigneeShipment) => setData({ shipment });
  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/consignee/incoming"
        className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-dark"
      >
        &larr; Back to shipments
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="break-all text-[22px] font-bold">{s.number}</h1>
        <StatusChip label={s.statusLabel} testId="shipment-status" />
      </div>
      <DeliverySection s={s} />
      <CargoSection s={s} />
      <DriverSection s={s} />
      <DocumentsSection s={s} />
      <ReceiptSection s={s} onChange={update} />
      <TimelineSection s={s} />
    </div>
  );
}
