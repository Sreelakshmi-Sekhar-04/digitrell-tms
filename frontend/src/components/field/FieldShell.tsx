'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CONSIGNEE_NAV, DRIVER_NAV } from '@/constants/nav.constants';
import { isActive } from '@/utils/nav.utils';
import { NavIcon } from '@/components/shell/NavIcon';
import type { NotificationFeed } from '@/types/notification.types';

/**
 * The field apps (driver, consignee): mobile first, one column, a header with the unread count and a bottom bar
 * with the five tabs on every screen size. No desk menu, search, assistant or approvals.
 */
export function FieldShell({ workspace, children }: { workspace: 'DRIVER' | 'CONSIGNEE'; children: ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const nav = workspace === 'DRIVER' ? DRIVER_NAV : CONSIGNEE_NAV;
  const [unread, setUnread] = useState(0);
  const load = useCallback(async () => {
    try {
      setUnread((await api<NotificationFeed>('/notifications')).unreadCount);
    } catch {
      /* the count is a convenience */
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load, pathname]);

  return (
    <div className="min-h-screen bg-canvas pb-[76px]">
      <header className="sticky top-0 z-20 border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4">
          <Link href={nav[0].href} className="flex min-w-0 items-center gap-2" aria-label={`${workspace === 'DRIVER' ? 'Driver' : 'Consignee'} app home`}>
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-sm font-bold text-white">D</span>
            <span className="truncate text-[15px] font-semibold">{workspace === 'DRIVER' ? 'Driver' : 'Receiving'}</span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden truncate text-sm text-ink-muted sm:inline">{user?.name}</span>
            <Link href={nav[3].href} className="relative grid h-10 w-10 place-items-center rounded-full hover:bg-brand-tint" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
              <NavIcon name="bell" />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-attention px-1 text-center text-[11px] font-bold leading-[18px] text-white">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-4">{children}</main>
      <nav aria-label={workspace === 'DRIVER' ? 'Driver menu' : 'Consignee menu'} className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white">
        <ul className="mx-auto grid max-w-xl grid-cols-5">
          {nav.map((n) => {
            const active = isActive(pathname, n.href);
            return (
              <li key={n.href}>
                <Link
                  href={n.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold ${active ? 'text-brand' : 'text-ink-muted'}`}
                >
                  <NavIcon name={n.icon} />
                  <span className="text-center leading-tight">{n.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
