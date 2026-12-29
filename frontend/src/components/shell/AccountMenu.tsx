'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Glyph } from '@/components/dashboard/Glyph';

const itemCls =
  'flex min-h-[36px] w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm font-medium text-ink hover:bg-hover touch:min-h-[44px]';

/** Avatar + name + role with a chevron; opens the account links (messages, sign out). Escape and outside click close it. */
export function AccountMenu({
  name,
  initials,
  role,
  showMessages,
  onSignOut,
}: {
  name: string;
  initials: string;
  role: string;
  showMessages: boolean;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls="account-menu"
        aria-label={`Account menu, ${name}`}
        data-testid="account-menu-button"
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-[40px] items-center gap-2 rounded-btn px-1 hover:bg-hover touch:min-h-[44px]"
      >
        <span
          aria-hidden="true"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-tint text-xs font-bold text-brand-dark"
        >
          {initials}
        </span>
        <span className="hidden text-left text-xs leading-4 md:block">
          <span className="block font-semibold" data-testid="user-name">
            {name}
          </span>
          <span className="block text-ink-muted">{role}</span>
        </span>
        <Glyph name="chevron" size={14} className={`hidden text-ink-muted transition-transform md:block ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          id="account-menu"
          className="absolute right-0 z-50 mt-1.5 w-56 rounded-card border border-line bg-surface p-1 shadow-float"
        >
          <div className="border-b border-line-faint px-2.5 py-2 text-xs md:hidden">
            <div className="font-semibold">{name}</div>
            <div className="text-ink-muted">{role}</div>
          </div>
          {showMessages && (
            <Link href="/profile/messages" onClick={() => setOpen(false)} className={itemCls}>
              <Glyph name="mail" size={16} />
              My messages
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className={itemCls}
          >
            <Glyph name="signout" size={16} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
