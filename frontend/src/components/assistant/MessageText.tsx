import Link from 'next/link';
import type { ReactNode } from 'react';
import { Chip } from '@/components/ui/Chip';
import { statusTone, toBlocks, type TextPart } from '@/utils/assistant.utils';
import type { TripRef } from '@/types/assistant.types';

function Parts({ parts, onNavigate }: { parts: TextPart[]; onNavigate: () => void }) {
  return (
    <>
      {parts.map((p, i) =>
        p.href ? (
          <Link
            key={i}
            href={p.href}
            onClick={onNavigate}
            data-testid="assistant-trip-link"
            className="font-semibold text-brand-dark underline"
          >
            {p.text}
          </Link>
        ) : p.bold ? (
          <strong key={i} className="font-semibold">{p.text}</strong>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/** Plain text only: paragraphs and simple lists; only confirmed trip numbers become internal links. */
export function MessageText({
  content,
  trips,
  onNavigate,
  stamp,
}: {
  content: string;
  trips: TripRef[];
  onNavigate: () => void;
  /** Sits at the end of the last paragraph, so a short message stays one line high. */
  stamp?: ReactNode;
}) {
  const blocks = toBlocks(content, trips);
  const lastP = blocks.length - 1;
  const tail = blocks[lastP]?.kind === 'p';
  return (
    <div className="space-y-1.5 break-words">
      {blocks.map((b, i) =>
        b.kind === 'cards' ? (
          <ul key={i} className="divide-y divide-dashed divide-line-strong">
            {b.rows.map((r, j) => (
              <li key={j} className="min-w-0 py-1.5 first:pt-0 last:pb-0" data-testid="assistant-card-row">
                {(r.title || r.amount) && (
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 break-words font-bold">{r.title && <Parts parts={r.title} onNavigate={onNavigate} />}</span>
                    {r.amount && (
                      <span className="shrink-0 font-bold tabular-nums">
                        <Parts parts={r.amount} onNavigate={onNavigate} />
                      </span>
                    )}
                  </div>
                )}
                {r.detail && (
                  <p className="break-words text-[13px] text-ink-soft">
                    <Parts parts={r.detail} onNavigate={onNavigate} />
                  </p>
                )}
                {r.status && (
                  <span className="mt-1 block max-w-full overflow-hidden rounded-full" title={r.status}>
                    <Chip tone={statusTone(r.status)}>{r.status}</Chip>
                  </span>
                )}
                {r.note && (
                  <p className="mt-0.5 break-words text-[12px] text-ink-muted">
                    <Parts parts={r.note} onNavigate={onNavigate} />
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : b.kind === 'p' ? (
          <p key={i} className={i === 0 && b.parts.every((p) => p.bold) ? 'text-[14px] font-bold' : undefined}>
            <Parts parts={b.parts} onNavigate={onNavigate} />
            {tail && i === lastP && stamp}
          </p>
        ) : (
          (() => {
            const Tag = b.kind;
            return (
              <Tag key={i} className={`${b.kind === 'ul' ? 'list-disc' : 'list-decimal'} space-y-1 pl-5`}>
                {b.items.map((item, j) => (
                  <li key={j}>
                    <Parts parts={item} onNavigate={onNavigate} />
                  </li>
                ))}
              </Tag>
            );
          })()
        ),
      )}
      {!tail && stamp && <div className="flow-root">{stamp}</div>}
    </div>
  );
}
