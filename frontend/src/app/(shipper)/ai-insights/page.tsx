import { redirect } from 'next/navigation';

/** The shipper AI insights page now lives on Home (the AI insights rail). Kept so old links still work. */
export default function AiInsightsRoute() {
  redirect('/');
}
