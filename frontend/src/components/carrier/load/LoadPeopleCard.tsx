import { prettyPhone } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';

/** Driver history, consignee and the consignee's receipt: shown only for the parts that exist. */
export function LoadPeopleCard({ load: l }: { load: LoadDetail }) {
  const history = l.driverHistory ?? [];
  const c = l.consignee;
  const r = l.receipt;
  if (!history.length && !c && !r) return null;
  const qty =
    r && [r.shortQty ? `${r.shortQty} short` : '', r.damagedQty ? `${r.damagedQty} damaged` : ''].filter(Boolean);
  return (
    <Card className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-2">
      {history.length > 0 && (
        <section aria-labelledby="drv-hist">
          <h2 id="drv-hist" className="mb-3 text-base font-bold">
            Driver history
          </h2>
          <ul className="flex flex-col gap-2.5 text-sm">
            {history.map((h, i) => (
              <li key={i} className="rounded-lg border border-line px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{h.driverName}</span>
                  {h.truckNumber && <span className="text-ink-muted">{h.truckNumber}</span>}
                  {h.current && <Chip tone="success">Current</Chip>}
                </div>
                <div className="mt-0.5 text-xs text-ink-muted">
                  Assigned {dateTimeIST(h.assignedAt)}
                  {h.assignedBy ? ` by ${h.assignedBy}` : ''}
                  {' · '}
                  {h.acknowledgedAt ? `Acknowledged ${dateTimeIST(h.acknowledgedAt)}` : 'Not acknowledged yet'}
                  {h.endedAt && ` · Ended ${dateTimeIST(h.endedAt)}${h.endReason ? ` (${h.endReason})` : ''}`}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(c || r) && (
        <div className="flex flex-col gap-4">
          {c && (
            <section aria-labelledby="consignee-h">
              <h2 id="consignee-h" className="mb-3 text-base font-bold">
                Consignee
              </h2>
              <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
                <dt className="text-ink-muted">Name</dt>
                <dd>{c.name}</dd>
                <dt className="text-ink-muted">Contact</dt>
                <dd>
                  {c.contactName ?? '—'}
                  {c.phone && (
                    <>
                      {' · '}
                      <a href={`tel:${c.phone}`} className="font-semibold text-brand-dark hover:underline">
                        {prettyPhone(c.phone)}
                      </a>
                    </>
                  )}
                </dd>
                {c.deliveryNotes && (
                  <>
                    <dt className="text-ink-muted">Delivery notes</dt>
                    <dd>{c.deliveryNotes}</dd>
                  </>
                )}
              </dl>
            </section>
          )}
          {r && (
            <p className="text-sm">
              <strong>Consignee receipt:</strong> {r.label}
              {r.receivedAt && ` on ${dateTimeIST(r.receivedAt)}`}
              {qty && qty.length > 0 && ` (${qty.join(', ')})`}
              {r.rejectReason && ` · Reason: ${r.rejectReason}`}
              {r.remarks && ` · “${r.remarks}”`}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
