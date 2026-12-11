'use client';

import { ShipmentSearchList } from '@/components/consignee/ShipmentSearchList';

export default function HistoryPage() {
  return <ShipmentSearchList tab="history" title="Delivery history" empty="No past deliveries yet" />;
}
