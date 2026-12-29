'use client';

import Link from 'next/link';
import { useCallback } from 'react';
import { useParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { tonnes } from '@/utils/format.utils';
import { dateShort } from '@/utils/date.utils';
import type { EwbList, LoadDetail } from '@/types/carrier.types';
import { Chip } from '@/components/ui/Chip';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { ReasonsCard } from '@/components/carrier/ReasonsCard';
import { DriverAdvanceCard } from '@/components/carrier/execution/DriverAdvanceCard';
import { EwayBillsCard } from '@/components/carrier/eway/EwayBillsCard';
import { ReadyExtras } from '@/components/carrier/execution/ReadyExtras';
import { LoadStepper } from '@/components/carrier/load/LoadStepper';
import { OfferPanel } from '@/components/carrier/load/OfferPanel';
import { StatusPanel } from '@/components/carrier/load/StatusPanel';
import { LoadDetailsCard } from '@/components/carrier/load/LoadDetailsCard';
import { LoadDocumentsCard } from '@/components/carrier/load/LoadDocumentsCard';
import { LoadActivityCard } from '@/components/carrier/load/LoadActivityCard';

export default function CarrierLoadPage() {
  const { id } = useParams<{ id: string }>();
  const res = useApi<{ load: LoadDetail }>(`/carrier/loads/${id}`);
  // E-way bills exist once the load is this carrier's (the API answers 404 before that).
  const mine = !!res.data?.load.execution;
  const ewb = useApi<EwbList>(mine ? `/carrier/loads/${id}/eway` : null);
  const { reload: reloadLoad } = res;
  const { reload: reloadEwb } = ewb;
  const refresh = useCallback(() => {
    reloadLoad();
    reloadEwb();
  }, [reloadLoad, reloadEwb]);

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
        <StatusPanel load={l} ewb={ewb.data} onDone={refresh} />
      )}
      {l.panel === 'ready' && <ReadyExtras load={l} ewb={ewb.data} onDone={refresh} />}
      {l.execution && (
        <EwayBillsCard
          loadId={l.id}
          ewb={ewb.data}
          loading={ewb.loading}
          error={ewb.error}
          truckNumber={l.execution.truckNumber}
          onChanged={refresh}
        />
      )}
      {l.execution?.truckId && l.execution.driverId && <DriverAdvanceCard tripId={l.id} />}
      {l.execution && (
        <ReasonsCard key={`${l.execution.tracking.events.length}-${l.execution.exception?.id ?? ''}-${l.label}`} loadId={l.id} shipper={l.shipper} />
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <LoadDetailsCard load={l} />
        <LoadDocumentsCard load={l} />
        <LoadActivityCard load={l} />
      </div>
    </div>
  );
}
