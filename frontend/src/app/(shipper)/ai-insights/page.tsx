'use client';

import { AiInsightsPage } from '@/components/dashboard/AiInsightsPage';
import { SHIPPER_TARGET_HREF } from '@/components/dashboard/AiInsightParts';

/** The 4 fixed shipper questions; ids match POST /insights/ask. */
const QUESTIONS = [
  { id: 'today', label: "Today's summary" },
  { id: 'at-risk', label: 'Shipments at risk of delay' },
  { id: 'over-budget', label: 'Where am I over budget?' },
  { id: 'carriers', label: 'How are my carriers performing?' },
];

export default function AiInsightsRoute() {
  return (
    <AiInsightsPage
      heading="Ask about your shipments"
      questions={QUESTIONS}
      askEndpoint="/insights/ask"
      insightsEndpoint="/insights/ai"
      targetHref={SHIPPER_TARGET_HREF}
    />
  );
}
