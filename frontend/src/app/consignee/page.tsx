'use client';

import { useApi } from '@/hooks/useApi';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { ErrorPanel, Section } from '@/components/portal/PortalBits';
import { HomeTiles } from '@/components/consignee/HomeTiles';
import { ShipmentList } from '@/components/consignee/ShipmentRows';
import type { ConsigneeHome } from '@/types/consignee.types';

export default function ConsigneeHomePage() {
  const { data, error, reload } = useApi<ConsigneeHome>('/consignee/home');
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  if (!data)
    return (
      <Card className="p-5">
        <Skeleton lines={5} />
      </Card>
    );
  const lists = [
    { title: 'Awaiting your confirmation', rows: data.pendingConfirmation },
    { title: 'Needs attention', rows: data.attention },
    { title: 'Arriving today', rows: data.today },
    { title: 'In transit', rows: data.inTransit },
  ].filter((l) => l.rows.length);
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-[22px] font-bold">{data.consigneeName ? `Welcome, ${data.consigneeName}` : 'Welcome'}</h1>
      <HomeTiles counts={data.counts} />
      {lists.length ? (
        lists.map((l) => (
          <Section key={l.title} title={l.title}>
            <div className="-mx-4 -mb-4">
              <ShipmentList rows={l.rows} label={l.title} />
            </div>
          </Section>
        ))
      ) : (
        <Card>
          <EmptyState title="Nothing needs you right now">
            When a shipment is on its way to you, it shows up here.
          </EmptyState>
        </Card>
      )}
    </div>
  );
}
