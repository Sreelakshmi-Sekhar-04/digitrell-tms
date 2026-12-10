'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { tonnes } from '@/utils/format.utils';
import { dateShort } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Chip } from '@/components/ui/Chip';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { DriverAdvanceCard } from '@/components/carrier/execution/DriverAdvanceCard';
import { ReadyExtras } from '@/components/carrier/execution/ReadyExtras';
import { LoadStepper } from '@/components/carrier/load/LoadStepper';
import { OfferPanel } from '@/components/carrier/load/OfferPanel';
import { StatusPanel } from '@/components/carrier/load/StatusPanel';
import { LoadDetailsCard } from '@/components/carrier/load/LoadDetailsCard';
import { LoadDocumentsCard } from '@/components/carrier/load/LoadDocumentsCard';
import { LoadConsigneeCard } from '@/components/carrier/load/LoadConsigneeCard';
import { DriverReportsCard } from '@/components/field/DriverReportsCard';
import { useCanRun } from '@/hooks/useCanRun';
import { LoadActivityCard } from '@/components/carrier/load/LoadActivityCard';

export default function CarrierLoadPage() {
  const { id } = useParams<{ id: string }>();
  const res = useApi<{ load: LoadDetail }>(`/carrier/loads/${id}`);
  const canRun = useCanRun();

  if (res.loading && !res.data) return <Skeleton lines={6} />;
  if (res.error || !res.data)
    return (
      <Card>
        <EmptyState
          title="Couldn't open this shipment"
          action={
            <Link href="/carrier/shipments" className="font-semibold text-brand-dark underline">
              Back to Shipments
            </Link>
          }
        >
          {res.error}
        </EmptyState>
      </Card>
    );
  const l = res.data.load;

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-[13px] text-ink-muted">
        <Link href="/carrier/shipments" className="hover:underline">
          Shipments
        </Link>{' '}
        › {l.number}
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight">
            {l.origin} → {l.destination}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {l.number} · {l.shipper} · {l.truckType} · {tonnes(l.weightTonnes)} {l.material?.toLowerCase()} · pickup{' '}
            {dateShort(l.pickupDate)}
          </p>
        </div>
        <Chip tone={l.tone}>{l.label}</Chip>
      </div>
      <LoadStepper stage={l.stage} />
      {l.offer && (l.panel === 'offer' || (l.panel === 'quoted' && l.offer.action === 'QUOTE')) ? (
        <OfferPanel load={l} onDone={res.reload} />
      ) : (
        <StatusPanel load={l} onDone={res.reload} />
      )}
      {l.panel === 'ready' && <ReadyExtras load={l} onDone={res.reload} />}
      {l.execution?.truckId && l.execution.driverId && <DriverAdvanceCard tripId={l.id} />}
      <DriverReportsCard reports={l.driverReports} fileBase={`/carrier/loads/${l.id}`} canAcknowledge={canRun} onChanged={res.reload} />
      <LoadConsigneeCard consignee={l.consignee} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <LoadDetailsCard load={l} />
        <LoadDocumentsCard load={l} />
        <LoadActivityCard load={l} />
      </div>
    </div>
  );
}
