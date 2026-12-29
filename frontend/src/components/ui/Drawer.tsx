'use client';

import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Button } from './Button';
import { Icon } from './Icon';
import { useModal } from './useModal';

interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  /** True when the form has unsaved changes; closing then asks once. */
  dirty?: boolean;
  onClose: () => void;
  onSubmit?: (e: FormEvent) => void;
  footer?: ReactNode;
  /** Wider panel for tables (bulk upload). */
  wide?: boolean;
  /** Label of the close button in the footer ("Done" after a save). */
  closeLabel?: string;
  children: ReactNode;
}

/**
 * Right-hand drawer used for every add/edit form (approved design: "Add truck and invite user").
 * Full width on phones. Esc or Cancel closes it; unsaved changes ask once before closing.
 */
export function Drawer({ open, title, subtitle, dirty, onClose, onSubmit, footer, wide, closeLabel = 'Cancel', children }: DrawerProps) {
  const [confirming, setConfirming] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const requestClose = () => {
    if (dirty && !confirming) setConfirming(true);
    else {
      setConfirming(false);
      onClose();
    }
  };

  useEffect(() => {
    if (!open) return;
    setConfirming(false);
    const t = window.setTimeout(
      () => panelRef.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus(),
      30,
    );
    return () => window.clearTimeout(t);
  }, [open]);

  useModal(open, panelRef, requestClose);
  const titleId = useId();

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end sm:items-stretch">
      <div className="absolute inset-0 bg-ink/35" onClick={requestClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{ '--sticky-top': '0px' } as CSSProperties}
        className={`relative flex h-[94dvh] w-full ${wide ? 'sm:max-w-[960px]' : 'sm:max-w-[520px]'} flex-col rounded-t-dialog bg-surface shadow-float sm:h-full sm:rounded-none sm:rounded-l-dialog`}
      >
        <form onSubmit={onSubmit} noValidate className="flex h-full min-h-0 flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-semibold">
                {title}
              </h2>
              {subtitle && <p className="mt-0.5 text-sm text-ink-muted">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={requestClose}
              aria-label="Close"
              className="-mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-btn text-ink-muted hover:bg-hover hover:text-ink touch:h-11 touch:w-11"
            >
              <Icon name="x" size={18} />
            </button>
          </div>
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4 [&>*]:shrink-0">{children}</div>
          {confirming ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 border-t border-tone-action-line bg-tone-action-bg px-5 py-3 text-sm text-tone-action-ink"
            >
              <span className="mr-auto font-semibold">Discard your changes?</span>
              <Button size="sm" variant="secondary" onClick={() => setConfirming(false)}>
                Keep editing
              </Button>
              <Button size="sm" variant="danger" onClick={requestClose}>
                Discard
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 border-t border-line bg-subtle px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              {footer}
              <Button variant="ghost" onClick={requestClose}>
                {closeLabel}
              </Button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
