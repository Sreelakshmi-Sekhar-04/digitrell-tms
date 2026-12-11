import type { ReactNode } from 'react';
import { WorkspaceGuard } from '@/components/shell/WorkspaceGuard';
import { PortalShell } from '@/components/portal/PortalShell';

/** Driver portal: signed-in drivers only; everyone else goes to their own Home. */
export default function DriverLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceGuard workspace="DRIVER" shell={PortalShell}>
      {children}
    </WorkspaceGuard>
  );
}
