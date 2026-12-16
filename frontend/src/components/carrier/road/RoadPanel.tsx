'use client';

import { useMemo, useState } from 'react';
import { useCall } from '@/hooks/useCall';
import { useCanRun } from '@/hooks/useCanRun';
import { ERR_BOX } from '@/constants/carrier.constants';
import { localToIso } from '@/utils/date.utils';
import { etaNeedsReason } from '@/constants/carrier.reasons';
import { DelayReasonFields } from '@/components/carrier/road/DelayReasonFields';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { LocationField } from '@/components/carrier/road/LocationField';
import { EventTimeline } from '@/components/carrier/road/EventTimeline';
import { RoadFacts } from '@/components/carrier/road/RoadFacts';
import { ProblemForm } from '@/components/carrier/road/ProblemForm';

/** Ready for pickup and In transit: record the steps in order, show the timeline. */
export function RoadPanel({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const canRun = useCanRun();
  const x = load.execution!;
  const ready = load.panel === 'ready';
  const c = useCall(onDone);
  const [eta, setEta] = useState('');
  const [where, setWhere] = useState('');
  const [locEta, setLocEta] = useState('');
  const [reasonCat, setReasonCat] = useState('');
  const [reasonNote, setReasonNote] = useState('');
  const [good, setGood] = useState('');
  const [damaged, setDamaged] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [problem, setProblem] = useState(false);
  const post = (path: string, body: unknown, ok: string) => c.run(`/carrier/loads/${load.id}/${path}`, body, ok);
  // Hint only: the server decides whether the reason is required and answers 422 REASON_REQUIRED.
  const reasonNeeded = etaNeedsReason(locEta, x.tracking.promisedEta, x.tracking.eta) || c.code === 'REASON_REQUIRED';
  const reachedPickup = x.tracking.reachedPickup;
  const reachedDrop = x.tracking.reachedDrop;
  const pickupCity = load.pickup?.city;
  const dropCity = load.drop?.city;
  const tripCities = useMemo(
    () => [pickupCity, dropCity].filter((s): s is string => !!s),
    [pickupCity, dropCity],
  );

  return (
    <Card className="p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-bold">
          {ready
            ? reachedPickup
              ? 'At pickup'
              : 'Truck confirmed, going for pickup'
            : reachedDrop
              ? 'At the drop'
              : 'On the road'}
        </h2>
        <Chip tone="progress">{load.label}</Chip>
      </div>
      <RoadFacts load={load} />
      <div className="mt-4">
        <h3 className="mb-2 text-sm font-bold">Events</h3>
        <EventTimeline load={load} />
      </div>
      {c.error && !problem && (
        <p role="alert" className={`${ERR_BOX} mt-4`}>
          {c.error}
        </p>
      )}
      {!canRun ? (
        <p className="mt-4 text-sm text-ink-muted">Only the owner or traffic manager can record trip steps.</p>
      ) : (
        <div className="mt-4 flex flex-col gap-4">
          {ready && !reachedPickup && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                loading={c.busy}
                onClick={() => post('events', { type: 'REACHED_PICKUP' }, 'Reached pickup recorded.')}
              >
                Reached pickup
              </Button>
              <span className="text-xs text-ink-muted">
                Record this when the truck reaches {load.pickup?.name ?? 'the pickup'}.
              </span>
            </div>
          )}
          {ready && reachedPickup && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-full max-w-xs">
                <TextField
                  label="Expected arrival at drop"
                  required
                  type="datetime-local"
                  value={eta}
                  error={c.fields.eta}
                  onChange={(e) => setEta(e.target.value)}
                />
              </div>
              <Button
                loading={c.busy}
                onClick={() =>
                  post('events', { type: 'LOADED', eta: localToIso(eta) }, 'Loaded. The trip is in transit.')
                }
              >
                Loaded: start trip
              </Button>
            </div>
          )}
          {!ready && !reachedDrop && (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-full max-w-xs">
                  <LocationField
                    label="Where is the truck"
                    value={where}
                    error={c.fields.location}
                    onChange={setWhere}
                    placeholder="e.g. Solapur bypass"
                    tripCities={tripCities}
                  />
                </div>
                <div className="w-full max-w-xs">
                  <TextField
                    label="New ETA at drop"
                    optional
                    type="datetime-local"
                    value={locEta}
                    error={c.fields.eta}
                    onChange={(e) => setLocEta(e.target.value)}
                  />
                </div>
                {locEta && (
                  <DelayReasonFields
                    category={reasonCat}
                    note={reasonNote}
                    required={reasonNeeded}
                    errors={{ category: c.fields.category, note: c.fields.note }}
                    onCategory={setReasonCat}
                    onNote={setReasonNote}
                  />
                )}
                <Button
                  variant="secondary"
                  loading={c.busy}
                  onClick={() =>
                    post(
                      'events',
                      {
                        type: 'LOCATION',
                        location: where,
                        eta: localToIso(locEta),
                        reason: locEta && reasonCat ? { category: reasonCat, note: reasonNote.trim() || undefined } : undefined,
                      },
                      'Location updated.',
                    ).then((ok) => ok && (setWhere(''), setLocEta(''), setReasonCat(''), setReasonNote('')))
                  }
                >
                  Update location
                </Button>
              </div>
              <div>
                <Button
                  loading={c.busy}
                  onClick={() => post('events', { type: 'REACHED_DROP' }, 'Reached drop recorded.')}
                >
                  Reached drop
                </Button>
              </div>
            </>
          )}
          {!ready && reachedDrop && (
            <div>
              <h3 className="mb-2 text-sm font-bold">Delivered</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <TextField
                  label="Units in good order"
                  required
                  inputMode="numeric"
                  value={good}
                  error={c.fields.goodQty}
                  onChange={(e) => setGood(e.target.value)}
                />
                <TextField
                  label="Damaged or short"
                  required
                  inputMode="numeric"
                  value={damaged}
                  error={c.fields.damagedQty}
                  onChange={(e) => setDamaged(e.target.value)}
                />
                <TextField
                  label="Remarks"
                  optional
                  value={remarks}
                  error={c.fields.remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                />
              </div>
              <Button
                className="mt-3"
                loading={c.busy}
                onClick={() =>
                  post(
                    'delivered',
                    { goodQty: good, damagedQty: damaged, remarks: remarks || undefined },
                    'Delivered. Next: upload the signed POD.',
                  )
                }
              >
                Mark delivered
              </Button>
            </div>
          )}
          {!ready && !problem && (
            <div>
              <Button variant="ghost" onClick={() => setProblem(true)}>
                Report breakdown or delay
              </Button>
            </div>
          )}
        </div>
      )}
      {problem && <ProblemForm load={load} onDone={onDone} onCancel={() => setProblem(false)} />}
    </Card>
  );
}
