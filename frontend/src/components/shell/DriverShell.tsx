'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { homeFor } from '@/utils/auth.utils';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Card';
import { DriverPopup } from '@/components/driver/DriverPopup';
import { DriverBottomNav, DriverSideNav, driverTitle } from '@/components/driver/DriverBottomNav';
import { useIsLg } from '@/hooks/useMediaQuery';
import { NotificationBell } from '@/components/trips/NotificationBell';

/**
 * The driver's own screens: only a signed-in DRIVER gets in (anyone else goes to their own home). No carrier or shipper menu.
 * Phone and tablet: a compact top bar with the page title and a bottom tab bar. Laptop: a left menu with the driver's
 * name and transporter at the top and Sign out at the bottom. The round chat button is bottom right.
 */
export function DriverShell({ children }: { children: ReactNode }) {
  const { status, user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isDriver = user?.role === 'DRIVER';
  const lg = useIsLg();
  const leaving = useRef(false); // signing out on purpose: no "come back to" page

  useEffect(() => {
    if (status === 'signed-out') router.replace(leaving.current ? '/driver/login' : `/driver/login?next=${encodeURIComponent(pathname)}`);
    else if (status === 'signed-in' && user && !isDriver) router.replace(homeFor(user));
  }, [status, user, isDriver, pathname, router]);

  if (status !== 'signed-in' || !user || !isDriver) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Skeleton lines={3} />
      </div>
    );
  }

  const signOut = () => {
    leaving.current = true;
    logout().then(() => router.replace('/driver/login'));
  };
  const initial = (user.name || 'D').trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-canvas lg:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-surface lg:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
          <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-tint text-xs font-bold text-brand-dark">
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <div data-testid="driver-name" className="truncate text-sm font-semibold leading-4">{user.name}</div>
            <div className="truncate text-xs leading-tight text-ink-muted">Driver · {user.companyName}</div>
          </div>
        </div>
        <DriverSideNav />
        <div className="border-t border-line p-3">
          <Button variant="secondary" className="w-full" onClick={signOut}>
            Sign out
          </Button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-surface lg:hidden">
          <div className="mx-auto flex h-[52px] max-w-3xl items-center gap-2 px-3">
            <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-tint text-xs font-bold text-brand-dark">
              {initial}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold leading-4">{driverTitle(pathname)}</div>
              <div className="truncate text-xs text-ink-muted">{user.name} · {user.companyName}</div>
            </div>
            {!lg && <NotificationBell driver />}
            <Button variant="secondary" size="sm" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </header>
        {lg && (
          <div className="flex h-14 items-center justify-end border-b border-line bg-surface px-8">
            <NotificationBell driver />
          </div>
        )}
        <main className="mx-auto w-full min-w-0 max-w-3xl flex-1 px-3 py-4 pb-28 md:px-6 md:py-6 lg:max-w-6xl lg:px-8 lg:pb-10 lg:pt-5">{children}</main>
      </div>
      <DriverBottomNav />
      <DriverPopup />
    </div>
  );
}
