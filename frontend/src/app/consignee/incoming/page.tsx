'use client';

import { ShipmentSearchList } from '@/components/consignee/ShipmentSearchList';

export default function IncomingPage() {
  return <ShipmentSearchList tab="incoming" title="Incoming shipments" empty="Nothing is on its way right now" />;
}
