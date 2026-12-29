'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Card';
import { ADMIN_NAV, ADMIN_ROLE_LABELS } from '@/constants/admin.constants';
import { useAdminAuth } from './AdminAuth';

/** The staff console: header, left menu (top tabs on a phone) and a sign-in guard. */
export function AdminShell({ children }: { children: ReactNode }) {
  const { status, staff, logout } = useAdminAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (status === 'signed-out') router.replace(`/admin/login?next=${encodeURIComponent(pathname)}`);
  }, [status, pathname, router]);

  if (status !== 'signed-in' || !staff)
    return (
      <main className="mx-auto max-w-3xl p-8" aria-busy="true">
        <Skeleton lines={4} />
      </main>
    );

  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex items-center justify-between gap-4 border-b border-line bg-surface px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-btn bg-ink text-base font-bold text-white">
            D
          </span>
          <div>
            <div className="text-base font-bold leading-tight">DigitRell admin</div>
            <div className="text-xs text-ink-muted">Staff console</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <div className="text-sm font-semibold" data-testid="admin-staff-name">{staff.name}</div>
            <div className="text-xs text-ink-muted">{ADMIN_ROLE_LABELS[staff.role]}</div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              await logout();
              router.replace('/admin/login');
            }}
          >
            Sign out
          </Button>
        </div>
      </header>
      <div className="flex flex-col md:flex-row">
        <nav aria-label="Admin" className="border-b border-line bg-surface md:min-h-[calc(100vh-57px)] md:w-60 md:border-b-0 md:border-r">
          <ul className="flex gap-1 overflow-x-auto p-2 md:flex-col">
            {ADMIN_NAV.filter((n) => !n.adminOnly || staff.role === 'PLATFORM_ADMIN').map((n) => {
              const active = pathname === n.href || pathname.startsWith(n.href + '/');
              return (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[36px] items-center whitespace-nowrap rounded-btn px-2.5 text-sm font-medium touch:min-h-[44px] ${
                      active ? 'bg-brand-tint text-brand-dark' : 'text-ink-soft hover:bg-hover hover:text-ink'
                    }`}
                  >
                    {n.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <main className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
