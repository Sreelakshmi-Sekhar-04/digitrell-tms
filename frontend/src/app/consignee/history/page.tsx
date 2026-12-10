'use client';

import { useApi } from '@/hooks/useApi';
import { Card, Skeleton } from '@/components/ui/Card';
import { ShipmentList } from '@/components/consignee/ShipmentList';
import type { ConsigneeShipmentCard } from '@/types/field.types';

/** Delivery history: receipts confirmed, and cancelled shipments. */
export default function ConsigneeHistory() {
  const list = useApi<{ shipments: ConsigneeShipmentCard[] }>('/consignee/shipments?scope=history');
  return (
    <>
      <h1 className="text-xl font-bold">Delivery history</h1>
      {list.loading && !list.data ? (
        <Card className="p-4">
          <Skeleton />
        </Card>
      ) : (
        <ShipmentList items={list.data?.shipments ?? []} empty="No deliveries yet" label="Delivery history" />
      )}
    </>
  );
}
