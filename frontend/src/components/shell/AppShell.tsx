'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { homeFor } from '@/utils/auth.utils';
import { ROLE_LABELS } from '@/constants/auth.constants';
import { isActive } from '@/utils/nav.utils';
import { CARRIER_NAV, SHIPPER_NAV } from '@/constants/nav.constants';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/Toast';
import { AccountMenu } from '@/components/shell/AccountMenu';
import { Glyph } from '@/components/dashboard/Glyph';
import { NavIcon } from '@/components/shell/NavIcon';
import { NotificationBell } from '@/components/trips/NotificationBell';
import dynamic from 'next/dynamic';

const AssistantPopup = dynamic(() => import('@/components/assistant/AssistantPopup').then((m) => m.AssistantPopup), { ssr: false });

const TAB =
  'flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-btn px-1 text-[11.5px] font-semibold leading-tight focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';
const PILL = 'relative flex h-7 w-14 items-center justify-center rounded-full transition-colors';

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/**
 * Header + sidebar (desktop) / bottom tabs (phone), per the approved design. The same shell serves
 * both workspaces; the menu and the approvals source follow the signed-in company type.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const isCarrier = user?.companyType === 'CARRIER';
  const NAV = isCarrier ? CARRIER_NAV : SHIPPER_NAV;
  const approvalsHref = isCarrier ? '/carrier/approvals' : '/approvals';
  const approvalsApi = isCarrier ? '/carrier/approvals' : '/approvals';
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [moreOpen, setMoreOpen] = useState(false);
  const [approvals, setApprovals] = useState(0);
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  // Sidebar collapsed or not is remembered on this device only.
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem('dtms:sidebar') === 'collapsed');
    } catch {
      /* storage blocked: keep it open */
    }
  }, []);
  const toggleSidebar = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem('dtms:sidebar', c ? 'open' : 'collapsed');
      } catch {
        /* ignore */
      }
      return !c;
    });

  // Ctrl+K (Cmd+K on Mac) jumps to the shipment search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => setMoreOpen(false), [pathname]);

  // Approvals waiting: refreshed on every navigation and when a screen decides one.
  useEffect(() => {
    if (!user) return;
    let alive = true;
    const load = () =>
      api<{ count: number }>(approvalsApi)
        .then((r) => alive && setApprovals(r.count))
        .catch(() => undefined);
    load();
    window.addEventListener('dtms:approvals-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('dtms:approvals-changed', load);
    };
  }, [pathname, user, approvalsApi]);

  const badge = (href: string) =>
    href === approvalsHref && approvals > 0 ? (
      <>
        <span
          aria-hidden="true"
          data-testid="approvals-badge"
          className="ml-auto min-w-[22px] rounded-full bg-attention px-1.5 text-center text-xs font-bold leading-[22px] text-white"
        >
          {approvals}
        </span>
        <span className="sr-only">, {approvals} waiting</span>
      </>
    ) : null;

  if (!user) return null;

  const signOut = async () => {
    await logout();
    toast({ tone: 'info', title: 'Signed out.' });
    router.replace('/login');
  };

  const phonePrimary = NAV.filter((n) => n.primaryOnPhone);
  const phoneMore = NAV.filter((n) => !n.primaryOnPhone);
  const moreActive = phoneMore.some((n) => isActive(pathname, n.href));

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-4 py-3 md:h-[66px] md:flex-nowrap md:py-0 md:px-6">
        <Link href={homeFor(user)} className="flex items-center gap-3 rounded-btn" aria-label="DigitRell TMS home">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 items-center justify-center rounded-btn bg-brand font-display text-base font-bold text-white"
          >
            D
          </span>
          <span>
            <span className="block font-display text-[17px] font-bold leading-tight">DigitRell TMS</span>
            <span className="block text-xs text-ink-muted" data-testid="company-name">
              {user.companyName}
            </span>
          </span>
        </Link>
        <form
          role="search"
          className="order-last hidden w-full md:order-none md:mx-6 md:flex md:max-w-[560px] md:flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            const q = search.trim();
            router.push(q ? `/shipments?q=${encodeURIComponent(q)}&days=all` : '/shipments');
          }}
        >
          <label className="flex min-h-[44px] w-full items-center gap-2 rounded-btn border border-line-strong bg-[#FAFBFB] px-3.5">
            <Glyph name="search" size={18} className="text-ink-muted" />
            <input
              ref={searchRef}
              aria-label="Search all shipments"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search shipment, city, carrier, ref."
              className="w-full bg-transparent text-sm outline-none"
            />
            <kbd className="hidden shrink-0 rounded-md border border-line-strong bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-ink-muted lg:inline">
              Ctrl K
            </kbd>
          </label>
        </form>
        <div className="flex items-center gap-2 sm:gap-3">
          <NotificationBell carrier={isCarrier} />
          <AccountMenu
            name={user.name}
            initials={initials(user.name)}
            role={ROLE_LABELS[user.role] ?? user.role}
            showMessages={!isCarrier}
            onSignOut={signOut}
          />
        </div>
      </header>

      <div className="flex flex-1">
        <nav
          aria-label="Main"
          className={`sticky top-[66px] hidden h-[calc(100vh-66px)] shrink-0 flex-col gap-1.5 self-start border-r border-line bg-white py-4 transition-[width] md:flex ${collapsed ? 'z-20 w-[72px] overflow-visible px-2.5' : 'w-56 overflow-y-auto px-3'}`}
        >
          {NAV.map((n) => {
            const active = isActive(pathname, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? 'page' : undefined}
                className={`group relative flex min-h-[44px] items-center gap-3 rounded-btn px-3 text-[15px] font-medium ${active ? 'bg-brand-tint text-brand' : 'text-ink-soft hover:bg-[#F1F5F4]'}`}
              >
                <NavIcon name={n.icon} />
                <span className={collapsed ? 'sr-only' : ''}>{n.label}</span>
                {collapsed && <SideTip>{n.label}</SideTip>}
                {collapsed
                  ? n.href === approvalsHref &&
                    approvals > 0 && (
                      <>
                        <span
                          aria-hidden="true"
                          data-testid="approvals-badge"
                          className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-attention"
                        />
                        <span className="sr-only">, {approvals} waiting</span>
                      </>
                    )
                  : badge(n.href)}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-expanded={!collapsed}
            className="group relative mt-auto flex min-h-[44px] items-center gap-3 rounded-btn border-t border-line px-3 pt-2 text-[13.5px] font-medium text-ink-muted hover:text-brand-dark"
          >
            {collapsed && <SideTip>Expand sidebar</SideTip>}
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={collapsed ? 'rotate-180' : ''}
            >
              <path d="M11 17l-5-5 5-5M18 17l-5-5 5-5" />
            </svg>
            <span className={collapsed ? 'sr-only' : ''}>{collapsed ? 'Expand sidebar' : 'Collapse sidebar'}</span>
          </button>
        </nav>

        <main className="min-w-0 flex-1 px-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] pt-6 md:px-7 md:pb-12">{children}</main>
      </div>

      <AssistantPopup carrier={isCarrier} />

      {/* Phone: 4 bottom tabs; "More" opens the rest. */}
      <nav
        aria-label="Main (phone)"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 gap-1 border-t border-line bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1.5 shadow-[0_-4px_16px_rgba(23,33,43,.06)] backdrop-blur md:hidden"
      >
        {phonePrimary.map((n) => {
          const active = isActive(pathname, n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? 'page' : undefined}
              className={`${TAB} ${active ? 'text-brand' : 'text-ink-muted'}`}
            >
              <span className={`${PILL} ${active ? 'bg-brand-tint' : ''}`}>
                <NavIcon name={n.icon} size={22} active={active} />
                {n.href === approvalsHref && approvals > 0 && (
                  <span
                    aria-hidden="true"
                    data-testid="approvals-badge"
                    className="absolute -right-1 -top-1 min-w-[18px] rounded-full border-2 border-white bg-attention px-1 text-center text-[10px] font-bold leading-[14px] text-white"
                  >
                    {approvals > 99 ? '99+' : approvals}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate">{n.label}</span>
              {n.href === approvalsHref && approvals > 0 && <span className="sr-only">, {approvals} waiting</span>}
            </Link>
          );
        })}
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-controls="more-menu"
          onClick={() => setMoreOpen((o) => !o)}
          className={`${TAB} ${moreActive || moreOpen ? 'text-brand' : 'text-ink-muted'}`}
        >
          <span className={`${PILL} ${moreActive || moreOpen ? 'bg-brand-tint' : ''}`}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="5.5" cy="12" r="1.9" />
              <circle cx="12" cy="12" r="1.9" />
              <circle cx="18.5" cy="12" r="1.9" />
            </svg>
          </span>
          <span>More</span>
        </button>
      </nav>
      {moreOpen && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => setMoreOpen(false)}
          className="fixed inset-0 z-[39] cursor-default bg-ink/30 md:hidden"
        />
      )}
      {moreOpen && (
        <div
          id="more-menu"
          className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 rounded-t-2xl border-t border-line bg-white p-3 shadow-float md:hidden"
        >
          {phoneMore.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={isActive(pathname, n.href) ? 'page' : undefined}
              className="flex min-h-[48px] items-center rounded-btn px-3 text-sm font-medium hover:bg-brand-tint"
            >
              {n.label}
            </Link>
          ))}
          {!isCarrier && (
            <Link
              href="/profile/messages"
              className="flex min-h-[48px] items-center rounded-btn px-3 text-sm font-medium hover:bg-brand-tint"
            >
              My messages
            </Link>
          )}
          <button
            type="button"
            onClick={signOut}
            className="flex min-h-[48px] w-full items-center rounded-btn px-3 text-left text-sm font-semibold text-brand-dark hover:bg-brand-tint"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Label beside a collapsed sidebar icon, on hover or keyboard focus. Screen readers use the item's own text. */
function SideTip({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-lg bg-ink px-3 py-1.5 text-[13px] font-semibold text-white shadow-float group-hover:block group-focus-visible:block"
    >
      <span className="absolute -left-1 top-1/2 h-2 w-2 -translate-y-1/2 rotate-45 bg-ink" />
      {children}
    </span>
  );
}
