'use client';

import { useEffect, useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { ErrorPanel } from '@/components/portal/PortalBits';
import { ShipmentList } from './ShipmentRows';
import type { ConsigneeShipmentRow } from '@/types/consignee.types';

/** Incoming or history list with search by shipment number. */
export function ShipmentSearchList({
  tab,
  title,
  empty,
}: {
  tab: 'incoming' | 'history';
  title: string;
  empty: string;
}) {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error, reload } = useApi<{ shipments: ConsigneeShipmentRow[] }>(
    `/consignee/shipments?tab=${tab}&q=${encodeURIComponent(term)}`,
  );
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[22px] font-bold">{title}</h1>
      <TextField label="Search by shipment number" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      {error ? (
        <ErrorPanel message={error} onRetry={reload} />
      ) : !data ? (
        <Card className="p-5">
          <Skeleton lines={4} />
        </Card>
      ) : !data.shipments.length ? (
        <Card>
          <EmptyState title={term ? 'No shipment matches that number' : empty}>
            {term ? 'Check the number and try again.' : 'Shipments sent to you will appear here.'}
          </EmptyState>
        </Card>
      ) : (
        <Card>
          <ShipmentList rows={data.shipments} label={title} />
        </Card>
      )}
    </div>
  );
}
