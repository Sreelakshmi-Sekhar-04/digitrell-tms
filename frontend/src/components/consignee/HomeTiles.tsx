import Link from 'next/link';
import { HOME_TILES } from '@/constants/consignee.constants';
import type { ConsigneeHome } from '@/types/consignee.types';

/** Six count tiles; each links to the list it counts. */
export function HomeTiles({ counts }: { counts: ConsigneeHome['counts'] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {HOME_TILES.map((t) => {
        const n = counts[t.key];
        const hot = (t.key === 'pendingConfirmation' || t.key === 'attention') && n > 0;
        return (
          <li key={t.key}>
            <Link
              href={t.href}
              className={`flex min-h-[88px] flex-col justify-between rounded-card border p-3.5 hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${hot ? 'border-attention bg-white' : 'border-line bg-white'}`}
            >
              <span className="text-2xl font-bold leading-none">{n}</span>
              <span className="mt-2 text-[13px] font-semibold text-ink-soft">{t.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
