'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useCall } from '@/hooks/useCall';
import { useCanRun } from '@/hooks/useCanRun';
import { ERR_BOX, FIX_OPTIONS, PAYER_OPTIONS } from '@/constants/carrier.constants';
import { rupees } from '@/utils/format.utils';
import { dateTimeIST, localToIso } from '@/utils/date.utils';
import { hasRole, licenceCovers } from '@/utils/carrier.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { SelectField, TextField } from '@/components/ui/Field';
import { EventTimeline } from '@/components/carrier/road/EventTimeline';
import { DeliveryPhotos } from '@/components/trips/DeliveryPhotos';

/** On hold: the problem, the proposed fix and its state, a form to propose or change it, and Resume once it is done. */
export function HoldPanel({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const { user } = useAuth();
  const canRun = useCanRun();
  const isOwner = hasRole(user, 'OWNER');
  const x = load.execution!;
  const ex = x.exception;
  const p = ex?.proposal ?? null;
  const c = useCall(onDone);
  const [changing, setChanging] = useState(false);
  const [fix, setFix] = useState('SWAP');
  const [label, setLabel] = useState('');
  const [eta, setEta] = useState('');
  const [cost, setCost] = useState('');
  const [payer, setPayer] = useState('CARRIER');
  const [truckId, setTruckId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [reason, setReason] = useState('');
  const [resumeEta, setResumeEta] = useState('');
  const opts = x.swapOptions;
  // Only trucks and drivers that can take over now: same type, documents valid, free; licence covers the truck.
  const trucks = (opts?.trucks ?? []).filter(
    (t) => t.id !== x.truckId && t.matchesType && (t.status === 'READY' || t.status === 'EXPIRING'),
  );
  const truck = trucks.find((t) => t.id === truckId);
  const swapDrivers = (opts?.drivers ?? []).filter(
    (d) => d.status === 'FREE' && (!truck || licenceCovers(d.licenceClass, truck)),
  );
  const driver = opts?.drivers.find((d) => d.id === driverId);
  const flagged = [
    truck?.status === 'BLOCKED' ? `${truck.number}: ${truck.note}` : '',
    driver?.status === 'BLOCKED' ? `${driver.name}: ${driver.note}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  const issue =
    c.code === 'COMPLIANCE_BLOCKED' ? c.error : flagged ? `Cannot swap without an override: ${flagged}.` : '';
  const showForm = canRun && ex && (!p?.label || ex.status === 'REJECTED' || changing);
  const canResume = canRun && ex && p?.label && ['OPEN', 'APPROVED'].includes(ex.status);

  const propose = () =>
    c
      .run(
        `/carrier/exceptions/${ex!.id}/proposal`,
        {
          fix,
          label,
          newEta: localToIso(eta),
          extraCost: cost || undefined,
          payer,
          swap: fix === 'SWAP' ? { truckId, driverId, override: issue && isOwner ? { reason } : undefined } : undefined,
        },
        'Fix proposed.',
      )
      .then((ok) => ok && setChanging(false));

  const status =
    ex?.status === 'AWAITING_SHIPPER'
      ? 'Waiting for the shipper to approve the extra cost'
      : ex?.status === 'APPROVED'
        ? 'The shipper approved the fix'
        : ex?.status === 'REJECTED'
          ? `The shipper rejected the fix${ex.decisionReason ? `: “${ex.decisionReason}”` : ''}`
          : p?.label
            ? 'No approval needed (you carry the cost)'
            : 'Propose a fix';

  if (ex?.kind === 'REFUSED')
    return (
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-lg font-bold">Delivery refused</h2>
          <Chip tone="danger">{load.label}</Chip>
        </div>
        <p className="text-sm">{ex.description}</p>
        <DeliveryPhotos side="carrier" tripId={load.id} photos={x.photos} kinds={['REFUSAL']} />
        <p className="mt-3 rounded-xl bg-tone-action-bg px-4 py-2.5 text-sm">
          {ex.decisionReason
            ? `The shipper decided: ${ex.decisionReason}`
            : 'Waiting for the shipper to decide: deliver again, return to the consignor, or hold. Keep the goods on the truck.'}
        </p>
        <div className="mt-4">
          <h3 className="mb-2 text-sm font-bold">Events</h3>
          <EventTimeline load={load} />
        </div>
      </Card>
    );

  return (
    <Card className="border-[#E9B8B8] p-5">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-bold">
          {ex
            ? `${ex.kind[0]}${ex.kind.slice(1).toLowerCase()}: ${p?.label ? 'fix proposed' : 'fix needed'}`
            : 'On hold'}
        </h2>
        <Chip tone="danger">On hold</Chip>
      </div>
      <p className="text-sm text-ink-muted">{ex?.description}</p>
      {p?.label && (
        <div className="mt-3 rounded-xl border-2 border-brand p-3 text-sm" data-testid="fix-proposal">
          <div className="font-bold">
            {p.label}
            {p.swap ? ` → ${p.swap.truckNumber} with ${p.swap.driverName}` : ''}
          </div>
          <div className="text-ink-muted">
            {p.newEta ? `New ETA ${dateTimeIST(p.newEta)}` : ''}
            {p.extraCost
              ? ` · extra cost ${rupees(p.extraCost)}, ${p.payer === 'SHIPPER' ? 'shipper pays' : 'you pay'}`
              : ''}
          </div>
          <div className="mt-1 font-semibold">{status}</div>
        </div>
      )}
      {c.error && !showForm && (
        <p role="alert" className={`${ERR_BOX} mt-3`}>
          {c.error}
        </p>
      )}
      {!canRun && <p className="mt-3 text-sm text-ink-muted">Only the owner or traffic manager can propose a fix.</p>}
      {canResume && !changing && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="w-full max-w-xs">
            <TextField
              label="New ETA at drop"
              optional
              type="datetime-local"
              value={resumeEta}
              error={c.fields.newEta}
              onChange={(e) => setResumeEta(e.target.value)}
            />
          </div>
          <Button
            loading={c.busy}
            onClick={() =>
              c.run(`/carrier/exceptions/${ex!.id}/resolve`, { newEta: localToIso(resumeEta) }, 'Back on the road.')
            }
          >
            {p?.fix === 'SWAP' ? 'Swap done: resume trip' : 'Fix done: resume trip'}
          </Button>
          <Button variant="secondary" onClick={() => setChanging(true)}>
            Change the proposal
          </Button>
        </div>
      )}
      {ex?.status === 'AWAITING_SHIPPER' && canRun && !changing && (
        <div className="mt-3">
          <Button variant="secondary" onClick={() => setChanging(true)}>
            Change the proposal
          </Button>
        </div>
      )}
      {showForm && (
        <div className="mt-4 rounded-xl border border-line-faint p-4">
          <h3 className="mb-2 text-base font-bold">
            {ex?.status === 'REJECTED' ? 'Propose another fix' : 'Propose a fix'}
          </h3>
          {c.error && (
            <p role="alert" className={ERR_BOX}>
              {c.error}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField label="Fix" value={fix} error={c.fields.fix} onChange={(e) => setFix(e.target.value)}>
              {FIX_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectField>
            <TextField
              label="What will you do"
              help="The shipper and the driver see this, so leave out amounts."
              required
              value={label}
              error={c.fields.label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Swap to a free truck from Hosur"
            />
            <TextField
              label="New ETA at drop"
              optional
              type="datetime-local"
              value={eta}
              error={c.fields.newEta}
              onChange={(e) => setEta(e.target.value)}
            />
            <TextField
              label="Extra cost (₹)"
              optional
              inputMode="decimal"
              value={cost}
              error={c.fields.extraCost}
              onChange={(e) => setCost(e.target.value)}
            />
            <SelectField
              label="Who pays"
              value={payer}
              error={c.fields.payer}
              onChange={(e) => setPayer(e.target.value)}
            >
              {PAYER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectField>
          </div>
          {fix === 'SWAP' && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SelectField
                label="Swap to truck"
                required
                value={truckId}
                error={c.fields['swap.truckId']}
                onChange={(e) => setTruckId(e.target.value)}
              >
                <option value="">{trucks.length ? 'Select a truck' : 'No truck of this type is ready'}</option>
                {trucks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.number} · {t.truckType}
                    {t.status === 'EXPIRING' ? ` · ${t.note}` : ''}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Driver"
                required
                value={driverId}
                error={c.fields['swap.driverId']}
                onChange={(e) => setDriverId(e.target.value)}
              >
                <option value="">
                  {swapDrivers.length ? 'Select a driver' : 'No free driver can drive this truck'}
                </option>
                {swapDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} · {d.licenceClass ?? 'no licence'}
                  </option>
                ))}
              </SelectField>
              <p className="text-xs text-ink-muted sm:col-span-2">
                The new truck and driver go through the same document and licence check as an assignment.
              </p>
            </div>
          )}
          {issue && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-[#E9B8B8] bg-tone-danger-bg p-3 text-sm text-[#7A1616]"
            >
              <div className="font-semibold">{issue}</div>
              {isOwner ? (
                <div className="mt-2 max-w-md text-ink">
                  <TextField
                    label="Owner override: reason"
                    required
                    value={reason}
                    error={c.fields['swap.override']}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </div>
              ) : (
                <p className="mt-1">Ask the owner to override, or pick another truck or driver.</p>
              )}
            </div>
          )}
          <div className="mt-3 flex gap-3">
            <Button loading={c.busy} disabled={!!issue && (!isOwner || !reason.trim())} onClick={propose}>
              {issue ? 'Propose with owner override' : 'Propose fix'}
            </Button>
            {changing && (
              <Button variant="ghost" onClick={() => setChanging(false)}>
                Cancel
              </Button>
            )}
          </div>
        </div>
      )}
      <div className="mt-4">
        <h3 className="mb-2 text-sm font-bold">Events</h3>
        <EventTimeline load={load} />
      </div>
    </Card>
  );
}
