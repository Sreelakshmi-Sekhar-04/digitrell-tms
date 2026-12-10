'use client';

import { Suspense } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { CONSIGNEE_BUCKETS } from '@/constants/field.constants';
import { Card, Skeleton } from '@/components/ui/Card';
import { ShipmentList } from '@/components/consignee/ShipmentList';
import type { ConsigneeShipmentCard } from '@/types/field.types';

const FILTERS = [{ key: 'ALL', label: 'All' }, ...CONSIGNEE_BUCKETS.filter((b) => b.key !== 'DELIVERED')];

function Incoming() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const show = params.get('show') ?? 'ALL';
  const list = useApi<{ shipments: ConsigneeShipmentCard[] }>('/consignee/shipments');
  const items = (list.data?.shipments ?? []).filter((s) => show === 'ALL' || s.bucket === show);
  return (
    <>
      <h1 className="text-xl font-bold">Incoming shipments</h1>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={show === f.key}
            onClick={() => router.replace(`${pathname}?show=${f.key}`, { scroll: false })}
            className={`min-h-[36px] rounded-full border px-3 text-[13px] font-semibold ${show === f.key ? 'border-brand bg-brand-tint text-brand-dark' : 'border-line-strong bg-white'}`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {list.loading && !list.data ? (
        <Card className="p-4">
          <Skeleton />
        </Card>
      ) : (
        <ShipmentList items={items} empty="No shipments here" label="Incoming shipments" />
      )}
    </>
  );
}

export default function ConsigneeShipments() {
  return (
    <Suspense fallback={null}>
      <Incoming />
    </Suspense>
  );
}
