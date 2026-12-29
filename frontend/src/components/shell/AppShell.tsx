'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/auth';
import { homeFor } from '@/utils/auth.utils';
import { ROLE_LABELS } from '@/constants/auth.constants';
import { CARRIER_NAV, SHIPPER_NAV } from '@/constants/nav.constants';
import { isActive } from '@/utils/nav.utils';
import { useApprovalCount } from '@/hooks/useApprovalCount';
import { useToast } from '@/components/ui/Toast';
import { Icon } from '@/components/ui/Icon';
import { AccountMenu } from '@/components/shell/AccountMenu';
import { BrandMark } from '@/components/shell/BrandMark';
import { PhoneNav } from '@/components/shell/PhoneNav';
import { ShipmentSearch } from '@/components/shell/ShipmentSearch';
import { Sidebar } from '@/components/shell/Sidebar';
import { NotificationBell } from '@/components/trips/NotificationBell';

const AssistantPopup = dynamic(() => import('@/components/assistant/AssistantPopup').then((m) => m.AssistantPopup), { ssr: false });

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/**
 * Sidebar + slim top bar (desktop) / top bar + bottom tabs (phone). The same shell serves both workspaces; the menu
 * and the approvals source follow the signed-in company type.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const isCarrier = user?.companyType === 'CARRIER';
  const nav = isCarrier ? CARRIER_NAV : SHIPPER_NAV;
  const approvalsHref = isCarrier ? '/carrier/approvals' : '/approvals';
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const approvals = useApprovalCount(approvalsHref, pathname, !!user);
  const [searching, setSearching] = useState(false); // phone search panel

  useEffect(() => setSearching(false), [pathname]);

  if (!user) return null;

  const signOut = async () => {
    await logout();
    toast({ tone: 'info', title: 'Signed out.' });
    router.replace('/login');
  };
  const here = nav.find((n) => isActive(pathname, n.href))?.label ?? 'DigitRell TMS';

  return (
    <div className="flex min-h-screen">
      <Sidebar
        items={nav}
        home={homeFor(user)}
        company={user.companyName}
        carrier={isCarrier}
        pathname={pathname}
        approvalsHref={approvalsHref}
        approvals={approvals}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-[52px] items-center gap-2 border-b border-line bg-surface px-3 md:h-14 md:gap-4 md:px-6">
          <Link href={homeFor(user)} aria-label="DigitRell TMS home" className="flex shrink-0 rounded-btn md:hidden">
            <BrandMark size={30} />
          </Link>
          <div className="min-w-0 flex-1 md:hidden">
            <div className="truncate text-sm font-semibold leading-4">{here}</div>
            <div className="truncate text-xs text-ink-muted">{user.companyName}</div>
          </div>
          <div className="hidden max-w-[440px] flex-1 md:block">
            <ShipmentSearch carrier={isCarrier} />
          </div>
          <div className="flex shrink-0 items-center gap-1 md:ml-auto md:gap-2">
            <button
              type="button"
              aria-label="Open search"
              aria-expanded={searching}
              onClick={() => setSearching((s) => !s)}
              className="flex h-11 w-11 items-center justify-center rounded-btn text-ink-soft hover:bg-hover md:hidden"
            >
              <Icon name={searching ? 'x' : 'search'} size={18} />
            </button>
            <NotificationBell carrier={isCarrier} />
            <AccountMenu
              name={user.name}
              initials={initials(user.name)}
              role={ROLE_LABELS[user.role] ?? user.role}
              showMessages={!isCarrier}
              onSignOut={signOut}
            />
          </div>
          {searching && (
            <div className="absolute inset-x-0 top-full border-b border-line bg-surface p-2 shadow-float md:hidden">
              <ShipmentSearch carrier={isCarrier} autoFocus onDone={() => setSearching(false)} />
            </div>
          )}
        </header>
        {/* The bottom padding keeps the last row and its action clear of the chat button (and the phone tabs). */}
        <main className="min-w-0 flex-1 px-4 pb-[calc(8rem+env(safe-area-inset-bottom))] pt-4 [--sticky-top:52px] md:px-6 md:pb-20 md:pt-5 md:[--sticky-top:56px]">
          <div className="mx-auto w-full max-w-[1440px]">{children}</div>
        </main>
      </div>
      <AssistantPopup carrier={isCarrier} />
      <PhoneNav
        items={nav}
        carrier={isCarrier}
        pathname={pathname}
        approvalsHref={approvalsHref}
        approvals={approvals}
        onSignOut={signOut}
      />
    </div>
  );
}
