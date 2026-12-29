'use client';

import { useApi } from '@/hooks/useApi';
import type { CarrierApproval } from '@/types/carrier.types';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { ApprovalCard } from '@/components/carrier/ApprovalCard';
import { DriverRequests } from '@/components/carrier/DriverRequests';

/** Carrier approvals inbox. Quote requests are accepted or passed on the shipment itself; invoices and driver advances above your limits appear here; fixes and overrides join later. */
export default function CarrierApprovalsPage() {
  const res = useApi<{ count: number; items: CarrierApproval[] }>('/carrier/approvals');
  const items = res.data?.items ?? [];

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <PageHeader title="Approvals" subtitle="Invoices and driver advances waiting for the owner or accounts appear here." />
      <DriverRequests />
      {res.loading && !res.data ? (
        <Skeleton />
      ) : res.error ? (
        <Card>
          <EmptyState
            title="Couldn't load approvals"
            action={
              <Button variant="secondary" onClick={res.reload}>
                Try again
              </Button>
            }
          >
            {res.error}
          </EmptyState>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            title="Nothing waiting for you"
            action={
              <LinkButton variant="secondary" href="/carrier/shipments?tab=action">
                Shipments needing action
              </LinkButton>
            }
          >
            Invoices and driver advances above your limits appear here when someone else prepares them.
          </EmptyState>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((a) => (
            <ApprovalCard key={a.id} a={a} onDecided={res.reload} />
          ))}
        </div>
      )}
    </div>
  );
}
