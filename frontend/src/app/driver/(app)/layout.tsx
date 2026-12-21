import type { ReactNode } from 'react';
import { DriverShell } from '@/components/shell/DriverShell';

/** Every driver screen requires a signed-in driver; everyone else goes to their own home. */
export default function DriverLayout({ children }: { children: ReactNode }) {
  return <DriverShell>{children}</DriverShell>;
}
