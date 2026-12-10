'use client';

import { AiInsightsPage } from '@/components/dashboard/AiInsightsPage';
import { CARRIER_TARGET_HREF } from '@/constants/carrier.insights';

/** The 4 carrier reports; ids match POST /carrier/insights/ask. */
const QUESTIONS = [
  { id: 'today', label: 'Daily trip operations' },
  { id: 'fleet', label: 'Fleet utilisation' },
  { id: 'revenue', label: 'Revenue and financial summary' },
  { id: 'compliance', label: 'Fleet compliance and expiring documents' },
];

export default function CarrierAiInsightsRoute() {
  return (
    <AiInsightsPage
      side="carrier"
      subtitle="Understand trip performance, fleet and revenue."
      questions={QUESTIONS}
      apiBase="/carrier/insights"
      targetHref={CARRIER_TARGET_HREF}
    />
  );
}
