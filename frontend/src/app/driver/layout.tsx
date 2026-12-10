import type { ReactNode } from 'react';
import { WorkspaceGuard } from '@/components/shell/WorkspaceGuard';

/** The driver app: DRIVER logins only; everyone else goes to their own workspace. */
export default function DriverLayout({ children }: { children: ReactNode }) {
  return <WorkspaceGuard workspace="DRIVER">{children}</WorkspaceGuard>;
}
