import Link from 'next/link';
import { toBlocks, type TextPart } from '@/utils/assistant.utils';
import type { TripRef } from '@/types/assistant.types';

function Parts({ parts, onNavigate }: { parts: TextPart[]; onNavigate: () => void }) {
  return (
    <>
      {parts.map((p, i) =>
        p.tripId ? (
          <Link
            key={i}
            href={`/trips/${encodeURIComponent(p.tripId)}`}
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
}: {
  content: string;
  trips: TripRef[];
  onNavigate: () => void;
}) {
  return (
    <div className="space-y-2 break-words">
      {toBlocks(content, trips).map((b, i) =>
        b.kind === 'p' ? (
          <p key={i}>
            <Parts parts={b.parts} onNavigate={onNavigate} />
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
    </div>
  );
}
