import type { ReactNode } from 'react';
import { WorkspaceGuard } from '@/components/shell/WorkspaceGuard';

/** The consignee app: CONSIGNEE logins only; everyone else goes to their own workspace. */
export default function ConsigneeLayout({ children }: { children: ReactNode }) {
  return <WorkspaceGuard workspace="CONSIGNEE">{children}</WorkspaceGuard>;
}
