'use client';

import { useApi } from '@/hooks/useApi';
import { prettyPhone } from '@/utils/format.utils';
import { Card, Skeleton } from '@/components/ui/Card';
import { FieldProfile } from '@/components/field/FieldProfile';

type Me = { consignee: { code: string; name: string; contactName: string | null; email: string | null; mobile: string | null; altPhone: string | null; address: string; deliveryNotes: string | null; shipper: string } };

export default function ConsigneeProfile() {
  const me = useApi<Me>('/consignee/me');
  if (!me.data)
    return (
      <Card className="p-4">
        <Skeleton />
      </Card>
    );
  const c = me.data.consignee;
  return (
    <FieldProfile
      title={`${c.name} (${c.code}), consignee of ${c.shipper}`}
      rows={[
        ['Sign-in email', c.email],
        ['Mobile', c.mobile ? prettyPhone(c.mobile) : null],
        ['Alternate phone', c.altPhone ? prettyPhone(c.altPhone) : null],
        ['Address', c.address],
        ['Delivery details', c.deliveryNotes],
      ]}
    />
  );
}
