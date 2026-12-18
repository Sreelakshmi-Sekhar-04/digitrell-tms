import type { Metadata, Viewport } from 'next';
import { DriverChat } from '@/components/driver-chat/DriverChat';

// The address holds the link's secret: keep it out of search engines and out of the referrer.
export const metadata: Metadata = {
  title: 'Trip updates',
  description: 'Update your trip',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};
export const viewport: Viewport = { themeColor: '#0A5360' };

/** The page a driver opens from WhatsApp: no login, no app shell. */
export default function DriverPage({ params }: { params: { token: string } }) {
  return <DriverChat key={params.token} token={params.token} />;
}
