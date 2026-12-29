import type { ReactNode } from 'react';
import { DriverShell } from '@/components/shell/DriverShell';

/** Every driver screen requires a signed-in driver; everyone else goes to their own home. */
export default function DriverLayout({ children }: { children: ReactNode }) {
  return (
    <DriverShell>
      {/* Drivers tap with work hands: every control is at least 48px on a touch screen. */}
      <div className="touch:[&_button]:min-h-[48px] touch:[&_input:not([type=checkbox]):not([type=file])]:min-h-[48px] touch:[&_select]:min-h-[48px]">
        {children}
      </div>
    </DriverShell>
  );
}
