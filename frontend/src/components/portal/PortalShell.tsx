'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { homeFor, portalOf } from '@/utils/auth.utils';
import { isActive } from '@/utils/nav.utils';
import { CONSIGNEE_NAV, DRIVER_NAV } from '@/constants/nav.constants';
import { useToast } from '@/components/ui/Toast';
import { NavIcon } from '@/components/shell/NavIcon';

/**
 * The frame of the driver and consignee portals: a slim header (who you are, sign out) and the portal's own
 * five items, as a bottom bar on a phone and a top bar on wider screens. Nothing from the internal workspace.
 */
export function PortalShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [unread, setUnread] = useState(0);
  const portal = user ? portalOf(user) : 'DRIVER';
  const NAV = portal === 'CONSIGNEE' ? CONSIGNEE_NAV : DRIVER_NAV;

  useEffect(() => {
    if (!user) return;
    let alive = true;
    const load = () =>
      api<{ unreadCount: number }>('/notifications')
        .then((r) => alive && setUnread(r.unreadCount))
        .catch(() => undefined);
    load();
    const t = setInterval(load, 30_000);
    window.addEventListener('dtms:notifications-changed', load);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener('dtms:notifications-changed', load);
    };
  }, [user, pathname]);

  if (!user) return null;
  const signOut = async () => {
    await logout();
    toast({ tone: 'info', title: 'Signed out.' });
    router.replace('/login');
  };
  const badge = (href: string) =>
    href.endsWith('/notifications') && unread > 0 ? (
      <span
        data-testid="portal-unread"
        className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-attention px-1 text-center text-[11px] font-bold leading-[18px] text-white md:static md:ml-1"
      >
        {unread}
        <span className="sr-only"> unread</span>
      </span>
    ) : null;

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Link href={homeFor(user)} className="flex items-center gap-2.5 rounded-btn" aria-label="Home">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-btn bg-brand font-display text-base font-bold text-white"
            >
              D
            </span>
            <span>
              <span className="block font-display text-[16px] font-bold leading-tight">
                {portal === 'CONSIGNEE' ? 'Receiving' : 'Driver'}
              </span>
              <span className="block text-xs text-ink-muted" data-testid="portal-user">
                {user.name} · {user.companyName}
              </span>
            </span>
          </Link>
          <button
            type="button"
            onClick={signOut}
            className="min-h-[44px] rounded-btn px-3 text-sm font-semibold text-brand-dark hover:bg-brand-tint"
          >
            Sign out
          </button>
        </div>
        <nav aria-label="Main" className="mx-auto hidden max-w-3xl gap-1 px-3 pb-2 md:flex">
          {NAV.map((n) => {
            const active = isActive(pathname, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[40px] items-center gap-2 rounded-btn px-3 text-sm font-medium ${active ? 'bg-brand-tint text-brand' : 'text-ink-soft hover:bg-[#F1F5F4]'}`}
              >
                <NavIcon name={n.icon} />
                {n.label}
                {badge(n.href)}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-28 pt-4 md:pb-10">{children}</main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {NAV.map((n) => {
          const active = isActive(pathname, n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[60px] flex-col items-center justify-center gap-1 text-[11px] font-semibold ${active ? 'text-brand' : 'text-ink-muted'}`}
            >
              <span className="relative">
                <NavIcon name={n.icon} />
                {badge(n.href)}
              </span>
              <span className="max-w-full truncate px-0.5">{n.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
