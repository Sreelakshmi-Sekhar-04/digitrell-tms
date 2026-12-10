'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { homeFor, workspaceOf, type Workspace } from '@/utils/auth.utils';
import { AppShell } from '@/components/shell/AppShell';
import { FieldShell } from '@/components/field/FieldShell';
import { Skeleton } from '@/components/ui/Card';

/**
 * Every screen requires a signed-in user, and each kind of user has its own workspace: shippers at `/…`, carriers
 * at `/carrier/…`, drivers at `/driver/…`, consignees at `/consignee/…`. Opening another workspace takes you to
 * your own Home (the API refuses it too; this only keeps people out of screens that would fail).
 */
export function WorkspaceGuard({ workspace, children }: { workspace: Workspace; children: ReactNode }) {
  const { status, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const wrongWorkspace = !!user && workspaceOf(user) !== workspace;

  useEffect(() => {
    if (status === 'signed-out') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (status === 'signed-in' && user && workspaceOf(user) !== workspace) router.replace(homeFor(user));
  }, [status, user, workspace, pathname, router]);

  if (status !== 'signed-in' || !user || wrongWorkspace) {
    return (
      <div className="mx-auto max-w-md p-10">
        <Skeleton lines={3} />
      </div>
    );
  }

  if (workspace === 'DRIVER' || workspace === 'CONSIGNEE') return <FieldShell workspace={workspace}>{children}</FieldShell>;
  return <AppShell>{children}</AppShell>;
}
