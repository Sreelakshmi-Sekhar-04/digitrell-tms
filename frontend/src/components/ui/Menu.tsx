'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { buttonClasses, type ButtonSize, type ButtonVariant } from './Button';
import { Icon, type IconName } from './Icon';

export interface MenuItem {
  label: string;
  onClick?: () => void;
  href?: string;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
}

/**
 * A button that opens a menu (row actions, "More"). Arrows move, Enter picks, Esc closes and returns focus.
 * The list is position:fixed so a scrolling table never clips it.
 */
export function Menu({
  label,
  items,
  children,
  variant = 'ghost',
  size = 'sm',
  className = '',
}: {
  /** Accessible name of the button, e.g. "Actions for SH-24123". */
  label: string;
  items: MenuItem[];
  /** Button content; a "…" icon when left out. */
  children?: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  const [at, setAt] = useState<CSSProperties | null>(null);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = !!at;

  const show = () => {
    const r = trigger.current!.getBoundingClientRect();
    const up = window.innerHeight - r.bottom < items.length * 44 + 16 && r.top > window.innerHeight - r.bottom;
    setAt({
      right: Math.max(8, window.innerWidth - r.right),
      ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    });
  };
  const close = (refocus = true) => {
    setAt(null);
    if (refocus) trigger.current?.focus();
  };
  const entries = () => Array.from(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []);

  useEffect(() => {
    if (!open) return;
    entries()[0]?.focus();
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!list.current?.contains(t) && !trigger.current?.contains(t)) setAt(null);
    };
    const gone = () => setAt(null);
    document.addEventListener('mousedown', away);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', gone);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', gone);
    };
  }, [open]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') close();
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const all = entries();
      const i = all.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length;
      all[next]?.focus();
    }
  };

  const itemClass = (m: MenuItem) =>
    `flex min-h-[32px] w-full items-center gap-2 rounded-md px-2.5 text-left text-sm font-medium touch:min-h-[44px] ${m.danger ? 'text-tone-danger hover:bg-tone-danger-bg focus:bg-tone-danger-bg' : 'text-ink hover:bg-hover focus:bg-hover'} ${m.disabled ? 'cursor-not-allowed opacity-50' : ''}`;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(e) => {
          e.stopPropagation();
          if (open) close();
          else show();
        }}
        className={buttonClasses(variant, size, `${children ? '' : 'min-w-[30px] !px-1.5 touch:min-w-[44px]'} ${className}`)}
      >
        {children ?? <Icon name="more" size={18} />}
      </button>
      {at && (
        <div
          ref={list}
          id={id}
          role="menu"
          aria-label={label}
          style={at}
          onKeyDown={onKeyDown}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[60] min-w-[180px] max-w-[calc(100vw-16px)] rounded-card border border-line bg-surface p-1 text-left shadow-float"
        >
          {items.map((m) => {
            const inner = (
              <>
                {m.icon && <Icon name={m.icon} size={15} />}
                {m.label}
              </>
            );
            return m.href && !m.disabled ? (
              <Link key={m.label} href={m.href} role="menuitem" tabIndex={-1} onClick={() => close(false)} className={itemClass(m)}>
                {inner}
              </Link>
            ) : (
              <button
                key={m.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                aria-disabled={m.disabled || undefined}
                onClick={() => {
                  if (m.disabled) return;
                  close();
                  m.onClick?.();
                }}
                className={itemClass(m)}
              >
                {inner}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
