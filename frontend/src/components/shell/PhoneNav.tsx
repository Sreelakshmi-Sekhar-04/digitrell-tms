'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { NavIcon } from '@/components/shell/NavIcon';
import { isActive } from '@/utils/nav.utils';
import type { NavItem } from '@/types/nav.types';

const TAB =
  'flex min-h-[54px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-btn px-1 text-2xs font-semibold focus-visible:-outline-offset-2';
const PILL = 'relative flex h-6 w-12 items-center justify-center rounded-full';
const ROW = 'flex min-h-[48px] w-full items-center gap-3 rounded-btn px-3 text-left text-base font-medium hover:bg-hover';

/** Phone: 4 bottom tabs; "More" opens the rest in a bottom sheet. */
export function PhoneNav({
  items,
  carrier,
  pathname,
  approvalsHref,
  approvals,
  onSignOut,
}: {
  items: NavItem[];
  carrier: boolean;
  pathname: string;
  approvalsHref: string;
  approvals: number;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const primary = items.filter((n) => n.primaryOnPhone);
  const more = items.filter((n) => !n.primaryOnPhone);
  const moreOn = open || more.some((n) => isActive(pathname, n.href));

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const row = (href: string, label: string, icon: React.ReactNode) => (
    <Link
      key={href}
      href={href}
      aria-current={isActive(pathname, href) ? 'page' : undefined}
      className={`${ROW} ${isActive(pathname, href) ? 'bg-brand-tint text-brand' : ''}`}
    >
      {icon}
      {label}
    </Link>
  );
  const icon = (name: IconName) => <Icon name={name} size={18} />;

  return (
    <>
      <nav
        aria-label="Main (phone)"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 gap-1 border-t border-line bg-surface px-2 pb-[env(safe-area-inset-bottom)] pt-1 md:hidden"
      >
        {primary.map((n) => {
          const active = isActive(pathname, n.href);
          const waiting = n.href === approvalsHref && approvals > 0;
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? 'page' : undefined}
              className={`${TAB} ${active ? 'text-brand' : 'text-ink-muted'}`}
            >
              <span className={`${PILL} ${active ? 'bg-brand-tint' : ''}`}>
                <NavIcon name={n.icon} size={20} active={active} />
                {waiting && (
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
              {waiting && <span className="sr-only">, {approvals} waiting</span>}
            </Link>
          );
        })}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="more-menu"
          onClick={() => setOpen((o) => !o)}
          className={`${TAB} ${moreOn ? 'text-brand' : 'text-ink-muted'}`}
        >
          <span className={`${PILL} ${moreOn ? 'bg-brand-tint' : ''}`}>
            <Icon name="more" size={20} />
          </span>
          <span>More</span>
        </button>
      </nav>
      {open && (
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[39] cursor-default bg-ink/35 md:hidden"
          />
          <div
            id="more-menu"
            className="fixed inset-x-0 bottom-[calc(59px+env(safe-area-inset-bottom))] z-40 rounded-t-dialog border-b border-line bg-surface px-2 pb-2 pt-2 shadow-float md:hidden"
          >
            <span aria-hidden="true" className="mx-auto mb-1.5 block h-1 w-9 rounded-full bg-line-strong" />
            {more.map((n) => row(n.href, n.label, <NavIcon name={n.icon} />))}
            {!carrier && row('/profile/messages', 'My messages', icon('mail'))}
            <button type="button" onClick={onSignOut} className={`${ROW} text-brand-dark`}>
              {icon('signout')}
              Sign out
            </button>
          </div>
        </>
      )}
    </>
  );
}
