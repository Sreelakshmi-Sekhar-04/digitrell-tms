'use client';

import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formErrors } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { dateShort, timeIST, dateTimeIST } from '@/utils/date.utils';
import { closesText, hasRole } from '@/utils/carrier.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/Banner';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { Kpi } from '@/components/carrier/load/Kpi';
import { QuoteForm } from '@/components/carrier/load/QuoteForm';
import { CounterOfferForm } from '@/components/carrier/load/CounterOfferForm';

/**
 * The shipper's request to this carrier. Three cases:
 * - CONTRACT (or older one-by-one): the contract rate is fixed; Accept awards at once, or Pass.
 * - BROADCAST, contract carrier: agrees its contract rate (a quote; the shipper awards) or passes.
 * - BROADCAST, no contract rate: the carrier prices it in the QuoteForm, sends a counter offer (price with
 *   a reason), or passes.
 */
export function OfferPanel({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const o = load.offer!;
  const broadcast = o.mode === 'BROADCAST';
  const quoting = o.action === 'QUOTE';
  const sent = load.panel === 'quoted';
  const canAnswer = hasRole(user, 'OWNER', 'TRAFFIC_MANAGER');
  const [passing, setPassing] = useState(false);
  // Broadcast, no contract rate: a counter offer (freight, charges, reason, remarks) instead of a plain quote.
  const [countering, setCountering] = useState(false);
  const [requoting, setRequoting] = useState(false);
  const countered = quoting ? (o.myQuote?.counter ?? null) : null;
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const left = o.respondBy ? Math.max(0, Math.round((new Date(o.respondBy).getTime() - Date.now()) / 60000)) : null;

  const call = async (path: string, body: unknown, done: () => void) => {
    setBusy(true);
    setFormError('');
    try {
      await api(path, { method: 'POST', json: body });
      done();
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.body.code === 'OFFER_CLOSED') {
        setFormError('This quote request is no longer open to you.');
        onDone();
      } else {
        setFormError(formErrors(err).message);
      }
    } finally {
      setBusy(false);
    }
  };

  const title = quoting
    ? `Quote requested by ${load.shipper}`
    : broadcast
      ? `Quote request from ${load.shipper}`
      : `New quote request from ${load.shipper}`;
  const intro = quoting
    ? 'Send your rate for this shipment. The shipper compares quotes and awards one carrier.'
    : broadcast
      ? `Your contract rate applies. Reply by ${closesText(o.respondBy, left)}. Accepting sends this rate to the shipper, who then awards one carrier.`
      : `${o.amount != null ? `Reply by ${closesText(o.respondBy, left)}.` : 'Rate not set – ask the shipper to send again.'} ${
          o.mode === 'CONTRACT'
            ? 'Only you have this enquiry. Accept to take the shipment at this rate.'
            : 'If you pass or do not answer in time, it goes to the next carrier.'
        }`;
  const passDone = () =>
    toast({
      tone: 'info',
      title: 'You passed on this quote request.',
      text: broadcast || o.mode === 'CONTRACT' ? undefined : 'It goes to the next carrier.',
    });

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-ink-muted">{intro}</p>
        </div>
        <Chip tone={sent ? 'progress' : 'action'}>
          {sent ? (countered ? 'Counter offer sent' : 'Quote sent') : quoting ? 'Quote needed' : 'Reply needed'}
        </Chip>
      </div>
      {load.expectedDeliveryAt && (
        <p className="mb-3.5 text-sm" data-testid="offer-deliver-by">
          Deliver by <b>{dateTimeIST(load.expectedDeliveryAt)}</b>, set by the shipper.
        </p>
      )}
      {!quoting && (
        <div className="mb-4 grid grid-cols-1 divide-y divide-line rounded-btn border border-line bg-subtle sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <Kpi
            label="Contract rate"
            value={o.amount != null ? rupees(o.amount) : 'Not set'}
            note={o.amount != null ? 'per shipment, fixed' : 'Ask the shipper to send again'}
          />
          <Kpi
            label={broadcast ? 'Quote by' : 'Respond by'}
            value={o.respondBy ? timeIST(o.respondBy) : '—'}
            note={o.respondBy ? dateShort(o.respondBy) : undefined}
          />
          <Kpi
            label={`${load.truckType} trucks free on ${dateShort(load.pickupDate)}`}
            value={String(o.freeTrucks.length)}
            note={o.freeTrucks.join(', ') || 'None free with valid documents'}
          />
        </div>
      )}
      {formError && (
        <Banner tone="danger" className="mb-3">
          {formError}
        </Banner>
      )}
      {!canAnswer ? (
        <p className="text-sm text-ink-muted">Only the owner or traffic manager can answer quote requests.</p>
      ) : passing ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full max-w-sm">
            <TextField
              label="Why are you passing? (shown to the shipper)"
              optional
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. No truck free that day"
            />
          </div>
          <Button
            variant="danger"
            loading={busy}
            onClick={() => call(`/carrier/loads/${load.id}/decline`, { reason: reason || undefined }, passDone)}
          >
            Pass on this quote request
          </Button>
          <Button variant="ghost" onClick={() => setPassing(false)}>
            Back
          </Button>
        </div>
      ) : countering ? (
        <CounterOfferForm
          load={load}
          onCancel={() => setCountering(false)}
          onDone={() => {
            setCountering(false);
            setRequoting(false);
            onDone();
          }}
        />
      ) : quoting && countered && !requoting ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full rounded-card bg-brand-soft px-4 py-3 text-sm" role="status">
            <p className="font-semibold">
              Your counter offer: <span className="tabular">{rupees(o.myQuote?.amount)}</span>
              {countered.additionalCharges
                ? ` (${rupees(countered.freight)} freight + ${rupees(countered.additionalCharges)} charges)`
                : ''}
            </p>
            <p className="mt-0.5 text-ink-muted">Reason: {countered.reason}</p>
            {o.myQuote?.note && <p className="mt-0.5 text-ink-muted">Remarks: {o.myQuote.note}</p>}
          </div>
          <Button onClick={() => setCountering(true)}>Change counter offer</Button>
          <Button variant="secondary" onClick={() => setRequoting(true)}>
            Send a quote instead
          </Button>
        </div>
      ) : quoting ? (
        <div className="space-y-4">
          <QuoteForm load={load} onDone={onDone} />
          <div className="flex flex-wrap items-center gap-3 border-t border-line-faint pt-4">
            <Button variant="secondary" onClick={() => setCountering(true)}>
              Counter offer
            </Button>
            {!sent && (
              <Button variant="secondary" onClick={() => setPassing(true)}>
                Pass on this quote request
              </Button>
            )}
            <p className="w-full text-xs text-ink-muted">
              A counter offer sends your freight, any additional charges and the reason for your price.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {o.amount != null && (
            <Button
              loading={busy}
              onClick={() =>
                call(`/carrier/loads/${load.id}/accept`, undefined, () =>
                  toast(
                    broadcast
                      ? {
                          tone: 'success',
                          title: `Quote sent at ${rupees(o.amount!)}.`,
                          text: 'The shipper will award one carrier.',
                        }
                      : { tone: 'success', title: 'You won this shipment. Assign a truck and driver.' },
                  ),
                )
              }
            >
              Accept {rupees(o.amount)}
            </Button>
          )}
          <Button variant="ghost" onClick={() => setPassing(true)}>
            Pass on this quote request
          </Button>
          {o.amount != null && (
            <p className="w-full text-xs text-ink-muted">
              {broadcast
                ? `Accepting quotes ${rupees(o.amount)} to the shipper. You are not awarded yet.`
                : `Accepting awards you this shipment at ${rupees(o.amount)}.`}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
