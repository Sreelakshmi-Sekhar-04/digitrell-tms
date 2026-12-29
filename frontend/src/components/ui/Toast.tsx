'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

type ToastTone = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  text?: string;
  /** A button next to the close button, e.g. View. Pressing it also closes the toast. */
  action?: { label: string; onClick: () => void };
  /** Milliseconds before it disappears (default 6000). Hovering or focusing it pauses the clock. */
  ms?: number;
  /** Where it appears: bottom (default) or top right under the header (new-load alerts). */
  position?: 'bottom' | 'top-right';
}

const ToastContext = createContext<(t: Omit<Toast, 'id'>) => void>(() => undefined);

const toneIcon: Record<ToastTone, { name: IconName; cls: string }> = {
  success: { name: 'check-circle', cls: 'text-tone-success' },
  error: { name: 'alert', cls: 'text-tone-danger' },
  info: { name: 'info', cls: 'text-tone-progress' },
};

function ToastItem({ t, dismiss }: { t: Toast; dismiss: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const h = window.setTimeout(() => dismiss(t.id), t.ms ?? 6000);
    return () => window.clearTimeout(h);
  }, [paused, t.id, t.ms, dismiss]);
  return (
    <div
      role="status"
      data-testid="toast"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-card border border-line bg-surface py-2.5 pl-3 pr-2 text-sm text-ink shadow-float"
    >
      <Icon name={toneIcon[t.tone].name} size={18} className={`mt-px ${toneIcon[t.tone].cls}`} />
      <span className="min-w-0 flex-1">
        <strong className="font-semibold">{t.title}</strong>
        {t.text ? ` ${t.text}` : ''}
      </span>
      <span className="-my-1 flex shrink-0 items-center gap-1">
        {t.action && (
          <button
            type="button"
            data-testid="toast-action"
            onClick={() => {
              t.action!.onClick();
              dismiss(t.id);
            }}
            className="min-h-[28px] rounded-md border border-line-strong px-2 text-xs font-semibold text-brand-dark hover:bg-hover touch:min-h-[36px]"
          >
            {t.action.label}
          </button>
        )}
        <button
          type="button"
          onClick={() => dismiss(t.id)}
          aria-label="Close"
          data-testid="toast-close"
          className="min-h-[28px] min-w-[28px] rounded-md px-1.5 text-xs font-medium text-ink-muted hover:bg-hover hover:text-ink touch:min-h-[36px]"
        >
          {t.position === 'top-right' ? '×' : 'Dismiss'}
        </button>
      </span>
    </div>
  );
}

/** Toasts say what happened and what comes next. They stay until dismissed or 6 s pass. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const show = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts, { ...t, id }]);
  }, []);
  const top = toasts.filter((t) => t.position === 'top-right').reverse(); // newest first
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end md:pr-6">
        {toasts
          .filter((t) => t.position !== 'top-right')
          .map((t) => (
            <ToastItem key={t.id} t={t} dismiss={dismiss} />
          ))}
      </div>
      {top.length > 0 && (
        <div
          data-testid="toast-top"
          className="pointer-events-none fixed inset-x-0 top-[60px] z-40 flex flex-col items-center gap-2 px-4 md:top-[64px] md:items-end md:pr-6"
        >
          {top.map((t) => (
            <ToastItem key={t.id} t={t} dismiss={dismiss} />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
