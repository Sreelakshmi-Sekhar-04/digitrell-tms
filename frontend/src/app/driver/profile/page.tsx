'use client';

import { useApi } from '@/hooks/useApi';
import { dateShort } from '@/utils/date.utils';
import { prettyPhone } from '@/utils/format.utils';
import { Card, Skeleton } from '@/components/ui/Card';
import { FieldProfile } from '@/components/field/FieldProfile';

type Me = { driver: { name: string; phone: string; email: string | null; licenceNumber: string | null; licenceClass: string | null; licenceExpiry: string | null; carrier: string } };

export default function DriverProfile() {
  const me = useApi<Me>('/driver/me');
  if (!me.data)
    return (
      <Card className="p-4">
        <Skeleton />
      </Card>
    );
  const d = me.data.driver;
  return (
    <FieldProfile
      title={`Driver, ${d.carrier}`}
      rows={[
        ['Mobile', prettyPhone(d.phone)],
        ['Sign-in email', d.email],
        ['Licence', d.licenceNumber],
        ['Licence class', d.licenceClass],
        ['Licence valid to', d.licenceExpiry ? dateShort(d.licenceExpiry) : null],
      ]}
    />
  );
}
