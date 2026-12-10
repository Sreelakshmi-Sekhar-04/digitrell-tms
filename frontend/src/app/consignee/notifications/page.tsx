'use client';

import { FieldNotifications } from '@/components/field/FieldNotifications';

export default function ConsigneeNotifications() {
  return <FieldNotifications hrefFor={(id) => `/consignee/shipments/${id}`} />;
}
