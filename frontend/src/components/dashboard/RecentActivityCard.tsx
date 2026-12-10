import Link from 'next/link';
import { SectionCard } from '@/components/dashboard/HomeParts';
import { ago } from '@/utils/date.utils';
import type { HomeActivity } from '@/types/dashboard.types';

/** The last few events from the existing activity log: what happened, which shipment, who, how long ago. */
export function RecentActivityCard({ items }: { items: HomeActivity[] }) {
  return (
    <SectionCard
      id="activity-title"
      title="Recent activity"
      link={
        <Link href="/reports/activity" className="text-[13.5px] font-semibold text-brand-dark hover:underline">
          View all
        </Link>
      }
    >
      {items.length === 0 ? (
        <p className="px-4 py-4 text-[13px] text-ink-muted">No shipment activity in the last 7 days.</p>
      ) : (
        <ul className="divide-y divide-line-faint">
          {items.map((a) => (
            <li key={a.id} className="px-4 py-2.5 text-[13px]">
              <div className="leading-snug">{a.text}</div>
              <div className="mt-0.5 text-xs text-ink-muted">
                {a.tripId ? (
                  <Link href={`/shipments/${a.tripId}`} className="font-semibold text-brand-dark hover:underline">
                    {a.ref}
                  </Link>
                ) : (
                  a.ref
                )}{' '}
                · {a.who} · {ago(a.at)} ago
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
