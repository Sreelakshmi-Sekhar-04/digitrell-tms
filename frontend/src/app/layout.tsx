import './fonts.css';
import './globals.css';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth';
import { ToastProvider } from '@/components/ui/Toast';

/** The font every page uses, fetched early. See fonts.css. */
const PRELOAD_FONTS = ['/fonts/inter-latin.woff2'];

export const metadata = {
  title: 'DigitRell TMS',
  description: 'Shipper and carrier workspace for DigitRell road freight',
};
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' as const };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        {PRELOAD_FONTS.map((href) => (
          <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="anonymous" />
        ))}
      </head>
      <body>
        <AuthProvider>
          <ToastProvider>{children}</ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
