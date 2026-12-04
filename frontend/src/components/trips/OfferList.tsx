import { Chip } from '@/components/ui/Chip';
import { rupees } from '@/utils/format.utils';
import { timeIST } from '@/utils/date.utils';
import { QUOTE_CHIP } from '@/constants/trip.constants';
import { Countdown } from '@/components/trips/Countdown';
import type { TripDetail } from '@/types/trip.types';

const TH =
  'whitespace-nowrap border-b border-line bg-[#FAFBFB] px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wide text-ink-muted';

/**
 * Every carrier asked, with its rate and where it stands. Older trips list them in offer order (one at a time);
 * Contract and Broadcast trips list all open offers at once, each with its own answer-by countdown.
 */
export function OfferList({ trip }: { trip: TripDetail }) {
  const newMode = trip.sourcingMode != null;
  const heads = newMode
    ? ['Carrier', trip.sourcingMode === 'CONTRACT' ? 'Contract rate' : 'Price', 'Status']
    : ['#', 'Carrier', 'Contract rate', 'Status'];
  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-line">
      <table
        className="w-full border-collapse text-sm"
        aria-label={newMode ? 'Carriers asked' : 'Carriers in offer order'}
      >
        <thead>
          <tr>
            {heads.map((h) => (
              <th
                key={h}
                scope="col"
                className={`${TH} ${h === 'Contract rate' || h === 'Price' ? 'text-right' : 'text-left'}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {trip.quotes.map((q, i) => (
            <tr key={q.id} className={q.status === 'REQUESTED' || q.status === 'ACCEPTED' ? 'bg-[#F0F8F8]' : ''}>
              {!newMode && (
                <td className="border-b border-line-faint px-3.5 py-3 text-ink-muted">{q.sequence ?? i + 1}</td>
              )}
              <td className="border-b border-line-faint px-3.5 py-3">
                <div className="font-semibold">{q.carrier}</div>
                {(q.status === 'DECLINED' || q.status === 'REJECTED_BY_SHIPPER') && q.declineReason && (
                  <div className="mt-0.5 text-xs text-ink-muted">“{q.declineReason}”</div>
                )}
                {q.status === 'REQUESTED' &&
                  q.respondBy &&
                  (newMode ? (
                    <div className="mt-0.5 text-xs text-ink-muted">
                      Answer by <Countdown until={q.respondBy} closedText="Time is up" />
                    </div>
                  ) : (
                    <div className="mt-0.5 text-xs text-ink-muted">Answer by {timeIST(q.respondBy)}</div>
                  ))}
              </td>
              <td className="tabular border-b border-line-faint px-3.5 py-3 text-right font-bold">
                {newMode && q.amount == null ? (
                  <span className="font-normal text-ink-muted">Awaiting price</span>
                ) : (
                  rupees(q.amount)
                )}
              </td>
              <td className="border-b border-line-faint px-3.5 py-3">
                <Chip tone={QUOTE_CHIP[q.status].tone}>{q.statusLabel}</Chip>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
