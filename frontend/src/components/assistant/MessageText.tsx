import type { ReactNode } from 'react';
import Link from 'next/link';
import { toBlocks, type TextPart } from '@/utils/assistant.utils';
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
        b.kind === 'p' ? (
          <p key={i}>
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
