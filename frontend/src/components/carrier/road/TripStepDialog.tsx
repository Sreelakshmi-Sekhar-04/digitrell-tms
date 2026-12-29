'use client';

import { useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { useCall } from '@/hooks/useCall';
import { localToIso } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Banner } from '@/components/ui/Banner';
import { Button, LinkButton } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { EtaQuick } from '@/components/carrier/road/EtaQuick';

/**
 * The next step of a running trip, from a list: Reached pickup, then Loaded with its ETA, then Reached drop. Same
 * endpoint and rules as the shipment page. Close has the focus, so a stray Enter records nothing. Only the owner or
 * traffic manager is offered the button that opens it (the server checks the role again).
 */
export function TripStepDialog({ loadId, onClose, onChanged }: { loadId: string; onClose: () => void; onChanged: () => void }) {
  const res = useApi<{ load: LoadDetail }>(`/carrier/loads/${loadId}`);
  const [eta, setEta] = useState('');
  const c = useCall(onChanged);
  const l = res.data?.load;
  const x = l?.execution;
  const ready = l?.panel === 'ready';
  const step = !x
    ? null
    : ready
      ? x.tracking.reachedPickup
        ? 'LOADED'
        : 'REACHED_PICKUP'
      : l.panel === 'transit' && !x.tracking.reachedDrop
        ? 'REACHED_DROP'
        : null;

  const record = async () => {
    if (step === 'LOADED') {
      if (await c.run(`/carrier/loads/${loadId}/events`, { type: 'LOADED', eta: localToIso(eta) }, 'Loaded. The trip is in transit.')) onClose();
    } else if (step === 'REACHED_PICKUP') {
      // Stays open: loading is the next step, and it needs the arrival time. Said in the dialog, not in a toast,
      // which on a phone would cover the quick arrival times.
      if (await c.run(`/carrier/loads/${loadId}/events`, { type: 'REACHED_PICKUP' })) res.reload();
    } else if (await c.run(`/carrier/loads/${loadId}/events`, { type: 'REACHED_DROP' }, 'Reached drop recorded.')) onClose();
  };

  return (
    <Dialog
      open
      title={l ? `Update trip ${l.number}` : 'Update trip'}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" data-autofocus onClick={onClose}>
            Close
          </Button>
          <LinkButton variant="ghost" href={`/carrier/shipments/${loadId}`}>
            Open shipment
          </LinkButton>
          {step && (
            <Button loading={c.busy} onClick={record}>
              {step === 'LOADED' ? 'Loaded: start trip' : step === 'REACHED_PICKUP' ? 'Reached pickup' : 'Reached drop'}
            </Button>
          )}
        </>
      }
    >
      {!l && !res.error && <Skeleton lines={2} />}
      {res.error && <Banner tone="danger">{res.error}</Banner>}
      {c.error && <Banner tone="danger">{c.error}</Banner>}
      {l && x && (
        <p className="text-sm">
          <span className="font-semibold">
            {l.origin} → {l.destination}
          </span>
          <span className="block text-ink-muted">
            {[x.truckNumber, x.driverName].filter(Boolean).join(' · ')}
          </span>
        </p>
      )}
      {l && !step && <p className="text-sm text-ink-muted">{l.nextStep}</p>}
      {step === 'LOADED' && (
        <>
          <p role="status" className="text-sm font-semibold text-tone-success">
            Reached pickup recorded.
          </p>
          <TextField
            label="Expected arrival at drop"
            required
            type="datetime-local"
            value={eta}
            error={c.fields.eta}
            onChange={(e) => setEta(e.target.value)}
          />
          <EtaQuick label="Quick arrival times" onPick={setEta} />
        </>
      )}
    </Dialog>
  );
}
