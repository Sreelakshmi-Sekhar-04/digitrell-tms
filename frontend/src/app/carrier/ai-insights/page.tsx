'use client';

import { AiInsightsPage } from '@/components/dashboard/AiInsightsPage';
import { CARRIER_TARGET_HREF } from '@/constants/carrier.insights';

/** The 4 fixed carrier questions; ids match POST /carrier/insights/ask. */
const QUESTIONS = [
  { id: 'today', label: "Today's summary" },
  { id: 'quotes', label: 'Why am I losing quotes?' },
  { id: 'idle-trucks', label: 'Which trucks are idle?' },
  { id: 'money', label: 'What money is held up?' },
];

export default function CarrierAiInsightsRoute() {
  return (
    <AiInsightsPage
      heading="Ask about your business"
      questions={QUESTIONS}
      askEndpoint="/carrier/insights/ask"
      insightsEndpoint="/carrier/insights/ai"
      targetHref={CARRIER_TARGET_HREF}
      carrier
    />
  );
}
