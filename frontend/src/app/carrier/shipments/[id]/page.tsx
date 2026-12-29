'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { tonnes } from '@/utils/format.utils';
import { dateShort } from '@/utils/date.utils';
import type { EwbList, LoadDetail } from '@/types/carrier.types';
import { Chip } from '@/components/ui/Chip';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Button';
import { lastLoadsUrl } from '@/utils/carrier.utils';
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
  // The list as it was left (tab and search), for the breadcrumb.
  const [listUrl, setListUrl] = useState('/carrier/shipments');
  useEffect(() => setListUrl(lastLoadsUrl()), []);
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
            <LinkButton href={listUrl} variant="secondary">
              Back to Shipments
            </LinkButton>
          }
        >
          {res.error}
        </EmptyState>
      </Card>
    );
  const l = res.data.load;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={`${l.origin} → ${l.destination}`}
        breadcrumbs={[{ label: 'Shipments', href: listUrl }, { label: l.number }]}
        subtitle={`${l.number} · ${l.shipper} · ${l.truckType} · ${tonnes(l.weightTonnes)} ${l.material?.toLowerCase()} · pickup ${dateShort(l.pickupDate)}`}
        actions={<Chip tone={l.tone}>{l.label}</Chip>}
      />
      <LoadStepper stage={l.stage} />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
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
          <LoadActivityCard load={l} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <LoadDetailsCard load={l} />
          <LoadDocumentsCard load={l} />
        </div>
      </div>
    </div>
  );
}
