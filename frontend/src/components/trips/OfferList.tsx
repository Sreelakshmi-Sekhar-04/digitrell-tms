import { Chip } from '@/components/ui/Chip';
import { rupees } from '@/utils/format.utils';
import { timeIST } from '@/utils/date.utils';
import { QUOTE_CHIP } from '@/constants/trip.constants';
import type { TripDetail } from '@/types/trip.types';

/** Every contract-rate carrier in offer order with its fixed rate and where it stands. Only the shipper sees this. */
export function OfferList({ trip }: { trip: TripDetail }) {
  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-line">
      <table className="w-full border-collapse text-sm" aria-label="Carriers in offer order">
        <thead>
          <tr>
            {['#', 'Carrier', 'Contract rate', 'Status'].map((h) => (
              <th
                key={h}
                scope="col"
                className={`whitespace-nowrap border-b border-line bg-[#FAFBFB] px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wide text-ink-muted ${h === 'Contract rate' ? 'text-right' : 'text-left'}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {trip.quotes.map((q, i) => (
            <tr key={q.id} className={q.status === 'REQUESTED' || q.status === 'ACCEPTED' ? 'bg-[#F0F8F8]' : ''}>
              <td className="border-b border-line-faint px-3.5 py-3 text-ink-muted">{q.sequence ?? i + 1}</td>
              <td className="border-b border-line-faint px-3.5 py-3">
                <div className="font-semibold">{q.carrier}</div>
                {q.status === 'DECLINED' && q.declineReason && (
                  <div className="mt-0.5 text-xs text-ink-muted">“{q.declineReason}”</div>
                )}
                {q.status === 'REJECTED_BY_SHIPPER' && q.declineReason && (
                  <div className="mt-0.5 text-xs text-ink-muted">“{q.declineReason}”</div>
                )}
                {q.status === 'REQUESTED' && q.respondBy && (
                  <div className="mt-0.5 text-xs text-ink-muted">Answer by {timeIST(q.respondBy)}</div>
                )}
              </td>
              <td className="tabular border-b border-line-faint px-3.5 py-3 text-right font-bold">
                {rupees(q.amount)}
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
