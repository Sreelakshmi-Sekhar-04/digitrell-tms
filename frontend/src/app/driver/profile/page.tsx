'use client';

import { useApi } from '@/hooks/useApi';
import type { DriverProfile } from '@/types/driver.types';
import { LANGUAGE_LABELS } from '@/constants/master.constants';
import { prettyDate, prettyPhone } from '@/utils/format.utils';
import { Card, Skeleton } from '@/components/ui/Card';
import { CallLink, Detail, ErrorPanel, Section } from '@/components/portal/PortalBits';

export default function DriverProfilePage() {
  const { data, error, reload } = useApi<{ profile: DriverProfile }>('/driver/profile');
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
      <Section title="About me">
        <dl className="flex flex-col gap-3">
          <Detail label="Name">{p.name}</Detail>
          <Detail label="Mobile">{prettyPhone(p.phone)}</Detail>
          <Detail label="Email">{p.email}</Detail>
          <Detail label="Language">{LANGUAGE_LABELS[p.language] ?? p.language}</Detail>
        </dl>
      </Section>
      <Section title="Licence">
        <dl className="flex flex-col gap-3">
          <Detail label="Number">{p.licenceNumber}</Detail>
          <Detail label="Class">{p.licenceClass}</Detail>
          <Detail label="Valid to">{p.licenceExpiry ? prettyDate(p.licenceExpiry) : null}</Detail>
        </dl>
      </Section>
      <Section title="My transporter">
        <dl className="flex flex-col gap-3">
          <Detail label="Name">{p.carrier?.name}</Detail>
          <Detail label="Office phone">
            <CallLink phone={p.carrier?.phone} label={p.carrier?.phone ? prettyPhone(p.carrier.phone) : undefined} />
          </Detail>
        </dl>
      </Section>
    </div>
  );
}
