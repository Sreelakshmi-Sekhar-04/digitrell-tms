'use client';

import { useApi } from '@/hooks/useApi';
import { Card, Skeleton } from '@/components/ui/Card';
import { CallLink, Detail, ErrorPanel, Section } from '@/components/portal/PortalBits';
import type { ConsigneeProfile } from '@/types/consignee.types';

export default function ConsigneeProfilePage() {
  const { data, error, reload } = useApi<{ profile: ConsigneeProfile }>('/consignee/profile');
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  if (!data)
    return (
      <Card className="p-5">
        <Skeleton lines={5} />
      </Card>
    );
  const p = data.profile;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[22px] font-bold">Profile</h1>
      <Section title={p.name}>
        <dl className="grid gap-3 sm:grid-cols-2">
          <Detail label="Consignee number">{p.number}</Detail>
          <Detail label="Ships to you">{p.shipper}</Detail>
          <Detail label="Contact">{p.contactName}</Detail>
          <Detail label="Phone">
            <CallLink phone={p.phone} />
          </Detail>
          <Detail label="Email">{p.email && <span className="break-all">{p.email}</span>}</Detail>
          <Detail label="Signed in as">{p.you.name}</Detail>
          <div className="sm:col-span-2">
            <Detail label="Address">{p.address}</Detail>
          </div>
          <div className="sm:col-span-2">
            <Detail label="Delivery notes">{p.deliveryNotes}</Detail>
          </div>
        </dl>
        <p className="mt-4 text-xs text-ink-muted">To change these details, ask {p.shipper}.</p>
      </Section>
    </div>
  );
}
