'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { AuthProvider } from '@/lib/auth';
import { ToastProvider } from '@/components/ui/Toast';

/** The signed-in session and toasts, for every page except the driver's: /d/… has no login and must not read one. */
export function AppProviders({ children }: { children: ReactNode }) {
  if (usePathname()?.startsWith('/d/')) return <>{children}</>;
  return (
    <AuthProvider>
      <ToastProvider>{children}</ToastProvider>
    </AuthProvider>
  );
}
