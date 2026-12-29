'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { LinkButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { BrandMark } from '@/components/shell/BrandMark';
import { NavIcon } from '@/components/shell/NavIcon';
import { isActive } from '@/utils/nav.utils';
import type { NavItem } from '@/types/nav.types';

const KEY = 'dtms:sidebar';

/** Desktop sidebar: brand and company, the primary action, the grouped menu and the collapse button. */
export function Sidebar({
  items,
  home,
  company,
  carrier,
  pathname,
  approvalsHref,
  approvals,
}: {
  items: NavItem[];
  home: string;
  company: string;
  carrier: boolean;
  pathname: string;
  approvalsHref: string;
  approvals: number;
}) {
  const [collapsed, setCollapsed] = useState(false);

  // Collapsed or not is remembered on this device only.
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(KEY) === 'collapsed');
    } catch {
      /* storage blocked: keep it open */
    }
  }, []);
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(KEY, c ? 'open' : 'collapsed');
      } catch {
        /* ignore */
      }
      return !c;
    });

  const groups = [
    { caption: 'Operations', items: items.filter((n) => n.group !== 'manage') },
    { caption: 'Manage', items: items.filter((n) => n.group === 'manage') },
  ];

  return (
    <aside
      className={`sticky top-0 z-40 hidden h-screen shrink-0 flex-col border-r border-line bg-surface md:flex ${collapsed ? 'w-16' : 'w-60'}`}
    >
      <Link
        href={home}
        aria-label="DigitRell TMS home"
        className={`group relative flex h-14 shrink-0 items-center gap-2.5 border-b border-line ${collapsed ? 'justify-center' : 'px-4'}`}
      >
        <BrandMark />
        <span className={collapsed ? 'sr-only' : 'min-w-0'}>
          <span className="block text-sm font-[650] leading-4">DigitRell TMS</span>
          <span className="block truncate text-xs text-ink-muted" data-testid="company-name" title={company}>
            {company}
          </span>
        </span>
      </Link>

      {!carrier && (
        <div className="px-3 pt-3">
          <LinkButton
            href="/shipments/new"
            variant="secondary"
            className={`group relative w-full ${collapsed ? '!px-0' : ''}`}
            aria-label={collapsed ? 'New shipment' : undefined}
          >
            <Icon name="plus" size={16} />
            {collapsed ? <SideTip>New shipment</SideTip> : 'New shipment'}
          </LinkButton>
        </div>
      )}

      <nav
        aria-label="Main"
        className={`flex min-h-0 flex-1 flex-col gap-4 px-3 py-3 ${collapsed ? 'overflow-visible' : 'overflow-y-auto'}`}
      >
        {groups.map((g, gi) => (
          <div key={g.caption} className={`flex flex-col gap-0.5 ${collapsed && gi ? 'border-t border-line-faint pt-3' : ''}`}>
            {!collapsed && <p className="px-2.5 pb-1 text-2xs font-semibold uppercase tracking-wider text-ink-muted">{g.caption}</p>}
            {g.items.map((n) => {
              const active = isActive(pathname, n.href);
              const waiting = n.href === approvalsHref && approvals > 0;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? 'page' : undefined}
                  className={`group relative flex min-h-[44px] items-center gap-2.5 rounded-btn text-sm ${collapsed ? 'justify-center' : 'px-2.5'} ${active ? 'bg-brand-tint font-semibold text-brand' : 'font-medium text-ink-soft hover:bg-hover hover:text-ink'}`}
                >
                  <NavIcon name={n.icon} />
                  <span className={collapsed ? 'sr-only' : 'whitespace-nowrap'}>{n.label}</span>
                  {collapsed && <SideTip>{n.label}</SideTip>}
                  {waiting && (
                    <>
                      <span
                        aria-hidden="true"
                        data-testid="approvals-badge"
                        className={
                          collapsed
                            ? 'absolute right-1.5 top-2 h-2 w-2 rounded-full bg-attention'
                            : 'ml-auto min-w-[20px] rounded-full bg-attention px-1.5 text-center text-2xs font-bold leading-5 text-white'
                        }
                      >
                        {collapsed ? null : approvals}
                      </span>
                      <span className="sr-only">, {approvals} waiting</span>
                    </>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="border-t border-line p-2">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          className={`group relative flex min-h-[36px] w-full items-center gap-2.5 rounded-btn text-xs font-medium text-ink-muted hover:bg-hover hover:text-ink touch:min-h-[44px] ${collapsed ? 'justify-center' : 'px-3'}`}
        >
          <Icon name="collapse" size={16} className={collapsed ? 'rotate-180' : ''} />
          <span className={collapsed ? 'sr-only' : ''}>{collapsed ? 'Expand sidebar' : 'Collapse sidebar'}</span>
          {collapsed && <SideTip>Expand sidebar</SideTip>}
        </button>
      </div>
    </aside>
  );
}

/** Label beside a collapsed sidebar icon, on hover or keyboard focus. Screen readers use the item's own text. */
function SideTip({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1 text-xs font-semibold text-white shadow-float group-hover:block group-focus-visible:block"
    >
      {children}
    </span>
  );
}
