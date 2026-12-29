'use client';

import { useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { rupees } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { Dialog } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { Countdown, remaining } from '@/components/trips/Countdown';
import { ExtendOffer } from '@/components/trips/panels/ExtendOffer';
import { BroadcastNow } from '@/components/trips/panels/BroadcastNow';
import type { QuoteRow, TripPanelProps } from '@/types/trip.types';

const ANSWERED: QuoteRow['status'][] = ['QUOTED', 'AWARDED', 'ACCEPTED', 'LOST'];

/** Broadcast: the quotes side by side, with tags to help choose and an Award button per open quote. */
export function QuoteCompare({ trip, onChanged }: TripPanelProps) {
  const toast = useToast();
  const [target, setTarget] = useState<QuoteRow | null>(null);
  const [busy, setBusy] = useState(false);

  const quoted = trip.quotes.filter((q) => ANSWERED.includes(q.status) && q.amount != null);
  const waiting = trip.quotes.filter((q) => q.status === 'REQUESTED').length;
  const open = quoted.filter((q) => q.status === 'QUOTED');
  const cheapest = open.length ? Math.min(...open.map((q) => q.amount!)) : null;
  const best = open.find((q) => q.suggested) ?? null;
  const lapsed = (q: QuoteRow) => !!q.validUntil && new Date(q.validUntil).getTime() < Date.now();

  const award = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const r = await api<{ pending?: boolean }>(`/trips/${trip.id}/award`, {
        method: 'POST',
        json: { quoteId: target.id },
      });
      toast(
        r.pending
          ? {
              tone: 'success',
              title: `Sent for approval: ${target.carrier} at ${rupees(target.amount)}.`,
              text: 'The award goes ahead once someone with a high enough limit approves it.',
            }
          : { tone: 'success', title: `Awarded to ${target.carrier} at ${rupees(target.amount)}.` },
      );
    } catch (err) {
      const code = err instanceof ApiError ? err.body.code : '';
      const text =
        code === 'AWARD_PENDING'
          ? 'An award for this shipment is already waiting for approval.'
          : code === 'OFFER_CLOSED'
            ? 'This shipment was already awarded or cancelled.'
            : code === 'QUOTE_LAPSED'
              ? `${target.carrier}’s quote is no longer valid.`
              : err instanceof ApiError
                ? err.body.message
                : 'Something went wrong. Please try again.';
      toast({ tone: 'error', title: text });
    } finally {
      setBusy(false);
      setTarget(null);
      onChanged(); // always reload: a closed or lapsed quote changes what can be done next
    }
  };

  const tagsOf = (q: QuoteRow): ReactNode => {
    const tags: ReactNode[] = [];
    if (q.counter)
      tags.push(
        <Chip key="c" tone="action">
          Counter offer
        </Chip>,
      );
    else if (q.isContract)
      tags.push(
        <Chip key="c" tone="progress">
          Contract
        </Chip>,
      );
    if (best && q.id === best.id)
      tags.push(
        <Chip key="b" tone="success">
          Suggested
        </Chip>,
      );
    if (q.status === 'QUOTED' && open.length > 1 && q.amount === cheapest)
      tags.push(
        <Chip key="l" tone="action">
          Cheapest
        </Chip>,
      );
    if (q.overBudget)
      tags.push(
        <Chip key="o" tone="danger">
          Over budget
        </Chip>,
      );
    if (q.status === 'AWARDED' || q.status === 'ACCEPTED')
      tags.push(
        <Chip key="w" tone="success">
          Awarded
        </Chip>,
      );
    if (q.status === 'LOST') tags.push(<Chip key="x">Not chosen</Chip>);
    return tags.length ? <span className="flex flex-wrap gap-1.5">{tags}</span> : null;
  };

  const bestReason = (q: QuoteRow) =>
    best && q.id === best.id ? `Suggested: ${q.suggestedReason ?? ''}`.replace(/: $/, '') : null;

  const awardButton = (q: QuoteRow) =>
    trip.awardPending?.quoteId === q.id ? (
      <span className="text-sm font-semibold text-tone-action">Sent for approval</span>
    ) : trip.canAward && q.status === 'QUOTED' ? (
      <Button
        size="sm"
        onClick={() => setTarget(q)}
        disabled={lapsed(q)}
        title={lapsed(q) ? 'This quote is no longer valid' : undefined}
        aria-label={`Award to ${q.carrier} at ${rupees(q.amount)}`}
      >
        Award
      </Button>
    ) : null;

  const counterCells = (q: QuoteRow): [string, ReactNode][] =>
    q.counter
      ? [
          [
            'Counter offer',
            q.counter.additionalCharges
              ? `${rupees(q.counter.freight)} freight + ${rupees(q.counter.additionalCharges)} charges`
              : `${rupees(q.counter.freight)} freight`,
          ],
          ['Reason', q.counter.reason],
        ]
      : [];

  const cells = (q: QuoteRow): [string, ReactNode][] => [
    ...counterCells(q),
    ['Includes', q.includes || '—'],
    ['Truck', q.truckTypeOffered || '—'],
    ['Can pick up at', q.canPickupAt ? dateTimeIST(q.canPickupAt) : '—'],
    [
      'Valid until',
      q.validUntil ? (
        <>
          {dateTimeIST(q.validUntil)}
          {lapsed(q) && <span className="font-semibold text-tone-danger"> (lapsed)</span>}
        </>
      ) : (
        '—'
      ),
    ],
    ['Transit', q.transitDays ? `${q.transitDays} day${q.transitDays > 1 ? 's' : ''}` : '—'],
    ['On time with you', <span key="ot" data-testid="quote-ontime">{q.onTimeText ?? '—'}</span>],
    ...(q.warnings?.length
      ? ([
          [
            'Warnings',
            <span key="w" data-testid="quote-warning" className="font-medium text-attention">
              {q.warnings.join(' · ')}
            </span>,
          ],
        ] as [string, ReactNode][])
      : []),
    ['Note', q.note || '—'],
  ];

  const closed = !!trip.quotesClosedAt || (trip.quoteDeadline ? !remaining(trip.quoteDeadline) : false);

  return (
    <Card className="p-4">
      <h2 className="text-lg font-semibold">
        {quoted.length ? `${quoted.length} quote${quoted.length > 1 ? 's' : ''} received` : 'Waiting for quotes'}
      </h2>
      <p className="mt-1 text-sm text-ink-muted">
        {closed ? (
          'The quote window has closed.'
        ) : (
          <>
            Quotes due: <Countdown until={trip.quoteDeadline} />.
          </>
        )}
        {waiting > 0 && ` ${waiting} carrier${waiting > 1 ? 's' : ''} yet to answer.`}
      </p>

      {trip.awardPending && (
        <p className="mt-3 rounded-btn bg-brand-soft px-3 py-2 text-sm font-semibold" role="status">
          Award pending approval{trip.awardPending.carrier ? `: ${trip.awardPending.carrier}` : ''}
          {trip.awardPending.amount != null ? ` at ${rupees(trip.awardPending.amount)}` : ''}. The shipment stays open
          until it is decided.
        </p>
      )}

      {quoted.length === 0 ? (
        <div className="mt-4 rounded-card border border-line">
          <EmptyState title="No quotes">
            {closed
              ? 'No carrier has sent a price.'
              : 'Carriers have been asked. Prices will appear here as they come in.'}
          </EmptyState>
        </div>
      ) : (
        <>
          {/* Phone and tablet: one card per quote, so nothing scrolls sideways. */}
          <ul className="mt-4 flex flex-col gap-3 lg:hidden" aria-label="Quotes">
            {quoted.map((q) => (
              <li
                key={q.id}
                className={`rounded-card border p-4 ${q.status === 'AWARDED' ? 'border-brand bg-brand-soft' : 'border-line'}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold">{q.carrier}</div>
                    <div className="tabular text-lg font-bold">{rupees(q.amount)}</div>
                  </div>
                  {awardButton(q)}
                </div>
                <div className="mt-2">{tagsOf(q)}</div>
                {bestReason(q) && <p className="mt-1 text-xs text-ink-muted">{bestReason(q)}</p>}
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  {cells(q).map(([k, v]) => (
                    <div
                      key={k}
                      className={['Note', 'Includes', 'Reason', 'Counter offer'].includes(k) ? 'col-span-2' : ''}
                    >
                      <dt className="text-xs text-ink-muted">{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>

          <div className="mt-4 hidden overflow-x-auto rounded-card border border-line lg:block">
            <table className="w-full border-collapse text-sm" aria-label="Quotes">
              <thead>
                <tr>
                  {[
                    'Carrier',
                    'Price',
                    'Includes',
                    'Truck',
                    'Can pick up at',
                    'Valid until',
                    'Transit',
                    'Note',
                    'On time',
                    'Score',
                    '',
                  ].map((h, i) => (
                    <th
                      key={h || i}
                      scope="col"
                      className={`whitespace-nowrap border-b border-line bg-subtle px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-ink-muted ${h === 'Price' ? 'text-right' : 'text-left'}`}
                    >
                      {h || <span className="sr-only">Action</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {quoted.map((q) => {
                  const c = Object.fromEntries(cells(q));
                  return (
                    <tr key={q.id} className={`align-top ${q.status === 'AWARDED' ? 'bg-brand-soft' : ''}`}>
                      <th scope="row" className="border-b border-line-faint px-3 py-3 text-left font-normal">
                        <div className="font-semibold">{q.carrier}</div>
                        <div className="mt-1">{tagsOf(q)}</div>
                        {bestReason(q) && (
                          <div className="mt-1 max-w-[180px] text-xs text-ink-muted">{bestReason(q)}</div>
                        )}
                      </th>
                      <td className="tabular border-b border-line-faint px-3 py-3 text-right font-bold">
                        {rupees(q.amount)}
                      </td>
                      {[
                        'Includes',
                        'Truck',
                        'Can pick up at',
                        'Valid until',
                        'Transit',
                        'Note',
                        'On time',
                        'Score',
                      ].map((k) => (
                        <td key={k} className="max-w-[200px] border-b border-line-faint px-3 py-3">
                          {c[k]}
                        </td>
                      ))}
                      <td className="border-b border-line-faint px-3 py-3 text-right">{awardButton(q)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <ExtendOffer trip={trip} onChanged={onChanged} />
      <BroadcastNow trip={trip} onChanged={onChanged} />

      <Dialog
        open={!!target}
        title="Award this shipment?"
        onClose={() => (busy ? undefined : setTarget(null))}
        actions={
          <>
            <Button variant="secondary" data-autofocus onClick={() => setTarget(null)} disabled={busy}>
              Not yet
            </Button>
            <Button onClick={award} loading={busy}>
              Award to {target?.carrier}
            </Button>
          </>
        }
      >
        <p className="text-sm">
          {target?.carrier} will carry {trip.origin} → {trip.destination} for{' '}
          <strong className="tabular">{rupees(target?.amount)}</strong>. The other carriers are told the shipment went
          elsewhere. This can’t be undone.
        </p>
        {target?.overBudget && (
          <p role="alert" className="text-sm font-semibold text-tone-danger">
            This price is above your budget.
          </p>
        )}
      </Dialog>
    </Card>
  );
}
