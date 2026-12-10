'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Glyph } from '@/components/dashboard/Glyph';

const itemCls =
  'flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium text-ink hover:bg-brand-tint';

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
        className="flex min-h-[44px] items-center gap-2.5 rounded-btn px-1.5 hover:bg-brand-tint"
      >
        <span
          aria-hidden="true"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-tint text-[13px] font-bold text-brand-dark"
        >
          {initials}
        </span>
        <span className="hidden text-left text-[13px] leading-tight sm:block">
          <span className="block font-semibold" data-testid="user-name">
            {name}
          </span>
          <span className="block text-ink-muted">{role}</span>
        </span>
        <Glyph name="chevron" size={16} className={`text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          id="account-menu"
          className="absolute right-0 z-50 mt-2 w-56 rounded-xl border border-line bg-white p-1.5 shadow-float"
        >
          <div className="px-3 py-2 text-[13px] sm:hidden">
            <div className="font-semibold">{name}</div>
            <div className="text-ink-muted">{role}</div>
          </div>
          {showMessages && (
            <Link href="/profile/messages" onClick={() => setOpen(false)} className={itemCls}>
              <Glyph name="mail" />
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
            <Glyph name="signout" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
