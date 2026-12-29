import type { ReactNode } from 'react';

/** One settings group: what it is on the left (above on a phone), its fields on the right. */
export function SettingsSection({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-3 border-b border-line px-4 py-5 last:border-0 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-8">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {description && <p className="mt-1 text-xs text-ink-muted">{description}</p>}
      </div>
      <div className="flex min-w-0 max-w-3xl flex-col gap-3">{children}</div>
    </section>
  );
}

/** Save and undo, pinned to the bottom of the screen while there are unsaved changes. */
export function SaveBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 rounded-b-card border-t border-line bg-surface px-4 py-3 shadow-float max-lg:bottom-16">
      {children}
    </div>
  );
}
