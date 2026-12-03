import Link from 'next/link';
import { rupees } from '@/utils/format.utils';
import type { LaneInfo } from '@/types/booking.types';

/** Carriers on contract for this lane in offer order. Only the first is offered the load; the rest wait in line. */
export function OfferOrder({ info }: { info: LaneInfo }) {
  if (info.noContractRate) {
    return (
      <section
        aria-label="Carriers on contract for this lane"
        role="alert"
        className="rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3.5 text-sm text-[#7A1616]"
      >
        <h3 className="mb-1 text-[13px] font-semibold">Carriers on contract for this lane</h3>
        <p>
          <strong>{info.message}</strong>{' '}
          <Link href="/masters?tab=rate-cards" className="font-semibold underline">
            Open Master data › Rate cards
          </Link>
        </p>
      </section>
    );
  }
  return (
    <section aria-label="Carriers on contract for this lane" className="rounded-xl bg-brand-soft px-4 py-3.5 text-sm">
      <h3 className="mb-1.5 text-[13px] font-semibold text-ink-soft">Carriers on contract for this lane</h3>
      <ol className="flex flex-col gap-1">
        {info.carriers.map((c) => (
          <li key={c.id} className="flex flex-wrap justify-between gap-3">
            <span>
              <span className="text-ink-muted">{c.sequence}. </span>
              <span className={c.offeredFirst ? 'font-semibold' : ''}>{c.name}</span>
              {c.offeredFirst && (
                <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white">
                  Offered first
                </span>
              )}
              {c.transitDays ? (
                <span className="text-ink-muted">
                  {' '}
                  · {c.transitDays} day{c.transitDays > 1 ? 's' : ''}
                </span>
              ) : null}
            </span>
            <span className="tabular font-semibold">{rupees(c.rate)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-ink-muted">
        Lowest contract rate first. If a carrier passes or doesn&apos;t answer in time, the next one is offered the
        load.
      </p>
    </section>
  );
}
