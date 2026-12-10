'use client';

import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/lib/auth';
import { istGreeting } from '@/utils/date.utils';
import { CONSIGNEE_BUCKETS } from '@/constants/field.constants';
import { Card, Skeleton } from '@/components/ui/Card';
import { ShipmentList } from '@/components/consignee/ShipmentList';
import type { ConsigneeShipmentCard } from '@/types/field.types';

type List = { shipments: ConsigneeShipmentCard[]; counts: Record<string, number> };

/** Consignee Home: counts per list, then what needs the consignee now (confirmations and exceptions). */
export default function ConsigneeHome() {
  const { user } = useAuth();
  const list = useApi<List>('/consignee/shipments');
  const counts = list.data?.counts ?? {};
  const urgent = (list.data?.shipments ?? []).filter((s) => ['PENDING_CONFIRMATION', 'TODAY', 'EXCEPTION'].includes(s.bucket));
  return (
    <>
      <div>
        <h1 className="text-xl font-bold">
          Good {istGreeting()}, {user?.name.split(' ')[0]}
        </h1>
        <p className="text-sm text-ink-muted">Shipments coming to you from {user?.companyName}.</p>
      </div>
      {list.loading && !list.data ? (
        <Card className="p-4">
          <Skeleton />
        </Card>
      ) : (
        <>
          <ul aria-label="Shipment counts" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {CONSIGNEE_BUCKETS.map((b) => (
              <li key={b.key}>
                <Link
                  href={b.key === 'DELIVERED' ? '/consignee/history' : `/consignee/shipments?show=${b.key}`}
                  className="block rounded-card border border-line bg-white p-3 hover:border-brand"
                >
                  <span className="block text-2xl font-bold">{counts[b.key] ?? 0}</span>
                  <span className="text-xs text-ink-muted">{b.label}</span>
                </Link>
              </li>
            ))}
          </ul>
          <section aria-labelledby="now-h" className="flex flex-col gap-2">
            <h2 id="now-h" className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Needs you now</h2>
            <ShipmentList items={urgent} empty="Nothing to confirm right now" label="Needs you now" />
          </section>
        </>
      )}
    </>
  );
}
