import type { ReactNode } from 'react';

/** A titled group of related booking fields, so the one page reads as a few short steps. */
export function BookingGroup({
  step,
  title,
  hint,
  children,
}: {
  step?: number;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  const id = `booking-group-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <section
      aria-labelledby={id}
      data-testid="booking-group"
      className="flex flex-col gap-4 border-b border-line-faint pb-[18px] last:border-b-0"
    >
      <header className="flex items-baseline gap-2.5">
        {step !== undefined && (
          <span
            aria-hidden="true"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-tint text-[12px] font-bold text-brand-dark"
          >
            {step}
          </span>
        )}
        <div>
          <h2 id={id} className="text-[15px] font-bold text-ink">
            {title}
          </h2>
          {hint && <p className="text-[12.5px] text-ink-muted">{hint}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}
