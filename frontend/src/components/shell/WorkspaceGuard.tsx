'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { homeFor, portalOf } from '@/utils/auth.utils';
import type { Portal } from '@/types/auth.types';
import { AppShell } from '@/components/shell/AppShell';
import { Skeleton } from '@/components/ui/Card';

/**
 * Every screen requires a signed-in user, and each portal has its own area: shippers at `/…`, carriers at
 * `/carrier/…`, drivers at `/driver/…`, consignees at `/consignee/…`. Opening another area takes you to your own Home.
 */
export function WorkspaceGuard({
  workspace,
  children,
  shell: Shell = AppShell,
}: {
  workspace: Portal;
  children: ReactNode;
  /** The frame around the pages: the desk shell, or the driver / consignee portal shell. */
  shell?: (p: { children: ReactNode }) => ReactNode;
}) {
  const { status, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const wrongWorkspace = !!user && portalOf(user) !== workspace;

  useEffect(() => {
    if (status === 'signed-out') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (status === 'signed-in' && user && portalOf(user) !== workspace) router.replace(homeFor(user));
  }, [status, user, workspace, pathname, router]);

  if (status !== 'signed-in' || !user || wrongWorkspace) {
    return (
      <div className="mx-auto max-w-md p-10">
        <Skeleton lines={3} />
      </div>
    );
  }

  return <Shell>{children}</Shell>;
}
