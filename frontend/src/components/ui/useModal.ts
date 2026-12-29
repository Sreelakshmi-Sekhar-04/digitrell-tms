'use client';

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** Open modals, newest last: only the top one handles Escape and Tab. */
const stack: symbol[] = [];

// Registered before the modal is painted, so an Escape pressed the moment it shows is not lost. (Plain effect on the server.)
const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Modal behaviour for Dialog, Drawer and sheets: focus trap, Escape, page scroll lock, focus restored on close. */
export function useModal(open: boolean, panel: RefObject<HTMLElement>, onEscape: () => void) {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useBeforePaint(() => {
    if (!open) return;
    const me = Symbol();
    stack.push(me);
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === 'Escape' && !e.defaultPrevented) return escape.current();
      if (e.key !== 'Tab' || !panel.current) return;
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length);
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const inside = panel.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(me), 1);
      document.body.style.overflow = overflow;
      if (before?.isConnected) before.focus();
    };
  }, [open, panel]);
}
