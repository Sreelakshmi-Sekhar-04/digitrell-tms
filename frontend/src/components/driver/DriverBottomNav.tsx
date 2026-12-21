'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { DRIVER_NAV } from '@/constants/driver.constants';

const ICONS: Record<string, ReactNode> = {
  '/driver': <path d="M3 7h11v9H3zM14 10h4l3 3v3h-7zM7 19a1.8 1.8 0 100-3.6A1.8 1.8 0 007 19zm10 0a1.8 1.8 0 100-3.6A1.8 1.8 0 0017 19z" />,
  '/driver/earnings': <path d="M4 6h16v12H4zM4 10h16M15 14h2" />,
  '/driver/expenses': <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />,
  '/driver/leave': <path d="M5 5h14v15H5zM5 10h14M9 3v4M15 3v4" />,
  '/driver/profile': <path d="M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.6-7 8-7s8 3 8 7" />,
};

function Icon({ href }: { href: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[href]}
    </svg>
  );
}

const RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand';

/** The driver's five places on a phone or tablet: always at the bottom of the screen (thumb reach). Hidden on a laptop. */
export function DriverBottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Driver menu" data-testid="driver-nav" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto flex max-w-3xl">
        {DRIVER_NAV.map((n) => {
          const on = n.match(pathname);
          return (
            <li key={n.href} className="flex-1">
              <Link
                href={n.href}
                aria-current={on ? 'page' : undefined}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 text-[12px] font-semibold ${RING} ${on ? 'text-brand-dark' : 'text-ink-muted'}`}
              >
                <span className={`flex h-7 w-12 items-center justify-center rounded-full ${on ? 'bg-brand-tint' : ''}`}>
                  <Icon href={n.href} />
                </span>
                {n.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The same five places as a left menu on a laptop. */
export function DriverSideNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Driver menu" className="flex-1 px-3 py-4">
      <ul className="flex flex-col gap-1">
        {DRIVER_NAV.map((n) => {
          const on = n.match(pathname);
          return (
            <li key={n.href}>
              <Link
                href={n.href}
                aria-current={on ? 'page' : undefined}
                className={`flex min-h-[44px] items-center gap-3 rounded-btn px-3 text-sm font-semibold ${RING} ${on ? 'bg-brand-tint text-brand-dark' : 'text-ink-soft hover:bg-brand-soft'}`}
              >
                <Icon href={n.href} />
                {n.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Title for the phone top bar. */
export function driverTitle(pathname: string) {
  if (pathname.startsWith('/driver/trips')) return 'Trip details';
  return ({ '/driver/earnings': 'Earnings', '/driver/expenses': 'Expenses', '/driver/leave': 'Leave', '/driver/profile': 'Profile' } as Record<string, string>)[pathname] ?? 'My trips';
}
