import type { ReactNode } from 'react';

export interface TimelineItem {
  /** Already formatted, e.g. "26 Dec, 10:02". */
  when: ReactNode;
  who?: ReactNode;
  text: ReactNode;
}

/** History of a record, in the order given; the first item is marked as current. Put it in a Card under your own heading. */
export function Timeline({ items, className = '' }: { items: TimelineItem[]; className?: string }) {
  return (
    <ol className={`text-sm ${className}`}>
      {items.map((item, i) => (
        <li key={i} className="relative grid grid-cols-[12px_1fr] gap-2.5 pb-3 last:pb-0">
          <span aria-hidden="true" className="relative">
            <span className={`absolute left-[3px] top-[7px] h-1.5 w-1.5 rounded-full ${i === 0 ? 'bg-brand' : 'bg-line-strong'}`} />
            {i < items.length - 1 && <span className="absolute -bottom-3 left-[5.5px] top-[17px] w-px bg-line" />}
          </span>
          <span className="min-w-0 break-words">
            <span className="block">
              {item.text}
              {item.who && <span className="text-ink-muted"> · {item.who}</span>}
            </span>
            <span className="block text-xs text-ink-muted">{item.when}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
