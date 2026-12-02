'use client';

import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formErrors } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { dateShort, timeIST } from '@/utils/date.utils';
import { closesText, hasRole } from '@/utils/carrier.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { Kpi } from '@/components/carrier/load/Kpi';

/** Contract-rate offer: the amount is fixed by the shipper's contract; the carrier can only accept or pass. */
export function OfferPanel({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const o = load.offer!;
  const canAnswer = hasRole(user, 'OWNER', 'TRAFFIC_MANAGER');
  const [passing, setPassing] = useState(false);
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
        setFormError('This load is no longer offered to you.');
        onDone();
      } else {
        setFormError(formErrors(err).message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5">
      <div className="mb-3.5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">New load offer from {load.shipper}</h2>
          <p className="mt-1 text-sm text-ink-muted">
            {o.amount != null
              ? `Reply by ${closesText(o.respondBy, left)}.`
              : 'Rate not set – ask the shipper to send again.'}{' '}
            If you pass or do not answer in time, it goes to the next carrier.
          </p>
        </div>
        <Chip tone="action">Reply needed</Chip>
      </div>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi
          label="Contract rate"
          value={o.amount != null ? rupees(o.amount) : 'Not set'}
          note={o.amount != null ? 'per trip, fixed' : 'Ask the shipper to send again'}
        />
        <Kpi
          label="Respond by"
          value={o.respondBy ? timeIST(o.respondBy) : '—'}
          note={o.respondBy ? dateShort(o.respondBy) : undefined}
        />
        <Kpi
          label={`${load.truckType} trucks free on ${dateShort(load.pickupDate)}`}
          value={String(o.freeTrucks.length)}
          note={o.freeTrucks.join(', ') || 'None free with valid documents'}
        />
      </div>
      {formError && (
        <p
          role="alert"
          className="mb-3 rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm font-semibold text-[#7A1616]"
        >
          {formError}
        </p>
      )}
      {!canAnswer ? (
        <p className="text-sm text-ink-muted">Only the owner or traffic manager can answer load offers.</p>
      ) : passing ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full max-w-sm">
            <TextField
              label="Why are you passing?"
              optional
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. No truck free that day"
            />
          </div>
          <Button
            variant="danger"
            loading={busy}
            onClick={() =>
              call(`/carrier/loads/${load.id}/decline`, { reason: reason || undefined }, () =>
                toast({ tone: 'info', title: 'You passed on this load.', text: 'It goes to the next carrier.' }),
              )
            }
          >
            Pass on this load
          </Button>
          <Button variant="ghost" onClick={() => setPassing(false)}>
            Back
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {o.amount != null && (
            <Button
              loading={busy}
              onClick={() =>
                call(`/carrier/loads/${load.id}/accept`, undefined, () =>
                  toast({ tone: 'success', title: 'You won this load. Assign a truck and driver.' }),
                )
              }
            >
              Accept {rupees(o.amount)}
            </Button>
          )}
          <Button variant="secondary" onClick={() => setPassing(true)}>
            Pass on this load
          </Button>
          {o.amount != null && (
            <p className="w-full text-xs text-ink-muted">Accepting awards you this load at {rupees(o.amount)}.</p>
          )}
        </div>
      )}
    </Card>
  );
}
