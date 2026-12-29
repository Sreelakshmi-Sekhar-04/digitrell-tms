'use client';

import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { useModal } from './useModal';

/**
 * Confirm dialog for irreversible actions only. The safe choice comes first and has focus; Esc or the backdrop closes
 * it. A bottom sheet on phones; long content scrolls inside.
 */
export function Dialog({
  open,
  title,
  onClose,
  children,
  actions,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  actions: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), 20);
    return () => window.clearTimeout(t);
  }, [open]);
  useModal(open, ref, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 sm:items-center sm:p-4">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{ '--sticky-top': '0px' } as CSSProperties}
        className="relative flex max-h-[92dvh] w-full flex-col rounded-t-dialog bg-surface shadow-float sm:max-w-[460px] sm:rounded-dialog"
      >
        <h2 id={titleId} className="px-5 pb-1 pt-5 text-lg font-semibold">
          {title}
        </h2>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 py-2">{children}</div>
        <div className="flex flex-wrap justify-end gap-2 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">{actions}</div>
      </div>
    </div>
  );
}
