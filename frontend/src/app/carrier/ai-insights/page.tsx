import { redirect } from 'next/navigation';

/** The carrier AI insights page now lives on Home (the AI insights rail). Kept so old links still work. */
export default function CarrierAiInsightsRoute() {
  redirect('/carrier');
}
