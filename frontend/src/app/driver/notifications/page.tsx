'use client';

import { FieldNotifications } from '@/components/field/FieldNotifications';

export default function DriverNotifications() {
  return <FieldNotifications hrefFor={(id) => `/driver/trips/${id}`} />;
}
