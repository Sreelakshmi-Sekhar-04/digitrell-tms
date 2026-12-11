import type { ReactNode } from 'react';
import { WorkspaceGuard } from '@/components/shell/WorkspaceGuard';
import { PortalShell } from '@/components/portal/PortalShell';

/** Consignee portal: signed-in consignees only; everyone else goes to their own Home. */
export default function ConsigneeLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceGuard workspace="CONSIGNEE" shell={PortalShell}>
      {children}
    </WorkspaceGuard>
  );
}
