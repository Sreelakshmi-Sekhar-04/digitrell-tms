import type { ReactNode } from 'react';
import { AdminAuthProvider } from '@/components/admin/AdminAuth';

export const metadata = { title: 'DigitRell admin', robots: { index: false, follow: false } };

/** DigitRell staff area: its own session (separate from shipper and carrier sign-in). */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminAuthProvider>{children}</AdminAuthProvider>;
}
