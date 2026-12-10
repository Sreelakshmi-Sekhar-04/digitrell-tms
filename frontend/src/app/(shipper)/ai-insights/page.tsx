'use client';

import { AiInsightsPage } from '@/components/dashboard/AiInsightsPage';
import { SHIPPER_TARGET_HREF } from '@/components/dashboard/AiInsightParts';

/** The 4 shipper reports; ids match POST /insights/ask. */
const QUESTIONS = [
  { id: 'today', label: 'Daily logistics summary' },
  { id: 'at-risk', label: 'Shipments at risk' },
  { id: 'carriers', label: 'Carrier performance' },
  { id: 'over-budget', label: 'Freight spend and budget analysis' },
];

export default function AiInsightsRoute() {
  return (
    <AiInsightsPage
      side="shipper"
      subtitle="Understand shipment performance, cost and carrier operations."
      questions={QUESTIONS}
      apiBase="/insights"
      targetHref={SHIPPER_TARGET_HREF}
    />
  );
}
