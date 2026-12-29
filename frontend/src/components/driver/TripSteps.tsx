'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { DeliveryCodeField } from '@/components/carrier/road/DeliveryCodeField';
import { useOneAtATime } from '@/hooks/useDriverTrip';
import { deliveryCodeStatus, markDelivered, reportProblem, resendDeliveryCode, sendEvent, uploadPod } from '@/utils/driver.api';
import { allowedSteps } from '@/utils/driver.utils';
import { localToIso, nowIstLocal } from '@/utils/date.utils';
import { CARRIER_REASON_OPTIONS, etaNeedsReason } from '@/constants/carrier.reasons';
import { optionClass } from '@/constants/assistant.styles';
import { POD_ACCEPT, POD_MAX_BYTES, POD_TYPES, PROBLEM_KINDS, PROBLEM_MAX, STEP_LABELS } from '@/constants/driver.constants';
import type { DriverStep, DriverTrip, ProblemKind } from '@/types/driver.types';

type Result = (message: string) => void;

interface FormProps {
  trip: DriverTrip;
  step: DriverStep;
  /** The kind a typed or spoken report already named. */
  initialKind?: ProblemKind;
  /** Called after the API accepted the update. */
  done: (said: string) => void;
  cancel: () => void;
}

const AREA =
  'w-full rounded-btn border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline focus:outline-2 focus:outline-offset-1 focus:outline-brand';

/** The small forms behind the steps that need an answer: delivered quantities, a problem, the POD file. */
export function StepForm({ trip, step, initialKind, done, cancel }: FormProps) {
  const { busy, run } = useOneAtATime();
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [eta, setEta] = useState('');
  const [where, setWhere] = useState('');
  const [lateReason, setLateReason] = useState('');
  const [good, setGood] = useState('');
  const [damaged, setDamaged] = useState('0');
  const [missing, setMissing] = useState('0');
  const [otp, setOtp] = useState('');
  const [code, setCode] = useState(trip.deliveryCode);
  const booked = trip.materials.reduce((s, m) => s + (m.quantity ?? 0), 0);
  const [remarks, setRemarks] = useState('');
  const [kind, setKind] = useState<ProblemKind>(initialKind ?? 'DELAY');
  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const reasonId = useId();

  // The consignee may have confirmed through their link since the trip was loaded: then no code is needed.
  useEffect(() => {
    if (step !== 'delivered') return;
    let live = true;
    deliveryCodeStatus(trip.id)
      .then((c) => live && setCode(c))
      .catch(() => undefined); // the server checks again on Save
    return () => {
      live = false;
    };
  }, [step, trip.id]);

  // Hint only: the server decides whether a reason is required.
  const reasonNeeded = etaNeedsReason(eta, trip.expectedDeliveryAt, trip.eta);

  // A field's error goes as soon as that field is changed.
  const clear = (key: string) => setFields((f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== key)));

  const resend = async () => {
    setError('');
    const msg = await run(async () => setCode(await resendDeliveryCode(trip.id)));
    if (msg) setError(msg);
  };

  const fail = (f: Record<string, string>) => {
    setFields(f);
    return Object.keys(f).length > 0;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (step === 'delivered') {
      const g = Number(good);
      const d = Number(damaged || 0);
      const m = Number(missing || 0);
      const f: Record<string, string> = {};
      if (good === '' || !Number.isFinite(g) || g < 0) f.goodQty = 'Enter the quantity delivered in good condition.';
      if (!Number.isFinite(d) || d < 0) f.damagedQty = 'Enter 0 if nothing was damaged.';
      if (!Number.isFinite(m) || m < 0) f.shortQty = 'Enter 0 if nothing is missing.';
      if (fail(f)) return;
      const msg = await run(() => markDelivered(trip.id, { goodQty: g, damagedQty: d, shortQty: m, ...(otp ? { otp } : {}), ...(remarks.trim() ? { remarks: remarks.trim() } : {}) }));
      return msg ? setError(msg) : done('Delivered');
    }
    if (step === 'problem') {
      const text = reason.trim();
      const arrival = kind === 'DELAY' ? localToIso(eta) : undefined;
      const f: Record<string, string> = text ? {} : { reason: 'Say what happened, in a few words.' };
      if (arrival && !lateReason && reasonNeeded) f.category = 'Pick a reason for the delay.';
      if (fail(f)) return;
      const late = arrival
        ? {
            eta: arrival,
            ...(where.trim() ? { location: where.trim() } : {}),
            ...(lateReason ? { reason: { category: lateReason, note: text } } : {}),
          }
        : {};
      const msg = await run(() => reportProblem(trip.id, { kind, description: text, ...late }));
      return msg ? setError(msg) : done(kind === 'DELAY' ? 'Delay reported' : 'Problem reported');
    }
    if (step === 'pod') {
      if (!file) return void fail({ photo: 'Choose or take a photo of the signed POD.' });
      if (!POD_TYPES.includes(file.type)) return void fail({ photo: 'Use a JPG, PNG, WebP or PDF file.' });
      if (file.size > POD_MAX_BYTES) return void fail({ photo: 'That file is over 5 MB. Take the photo again at a lower quality.' });
      fail({});
      const msg = await run(() => uploadPod(trip.id, file, remarks.trim() || undefined));
      return msg ? setError(msg) : done('POD uploaded');
    }
  };

  return (
    <form onSubmit={submit} noValidate data-testid={`step-form-${step}`} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-3">
      <h3 className="text-sm font-semibold">{STEP_LABELS[step]}</h3>
      {error && (
        <p role="alert" className="rounded-card border border-tone-danger-line bg-tone-danger-bg px-3 py-2 text-sm font-semibold text-tone-danger-ink">
          {error}
        </p>
      )}
      {step === 'delivered' && (
        <>
          <TextField label="Delivered in good condition" type="number" inputMode="numeric" min={0} required value={good} onChange={(e) => (setGood(e.target.value), clear('goodQty'))} error={fields.goodQty} />
          <TextField label="Damaged" type="number" inputMode="numeric" min={0} value={damaged} onChange={(e) => (setDamaged(e.target.value), clear('damagedQty'))} error={fields.damagedQty} />
          <TextField label="Missing" type="number" inputMode="numeric" min={0} value={missing} onChange={(e) => (setMissing(e.target.value), clear('shortQty'))} error={fields.shortQty} />
          {booked > 0 && <p className="text-xs text-ink-muted">Booked: {booked}. Good, damaged and missing must add up to this.</p>}
          <DeliveryCodeField code={code} value={otp} onChange={setOtp} busy={busy} onResend={resend} />
          <TextField label="Remarks" optional value={remarks} maxLength={300} onChange={(e) => setRemarks(e.target.value)} />
        </>
      )}
      {step === 'problem' && (
        <>
          <SelectField label="What happened?" value={kind} onChange={(e) => setKind(e.target.value as ProblemKind)}>
            {PROBLEM_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </SelectField>
          {kind === 'DELAY' && (
            <TextField label="New arrival time at the drop" optional type="datetime-local" min={nowIstLocal()} value={eta} onChange={(e) => (setEta(e.target.value), clear('category'))} />
          )}
          {kind === 'DELAY' && eta && (
            <>
              <TextField label="Where are you now?" optional maxLength={80} value={where} onChange={(e) => setWhere(e.target.value)} />
              <SelectField
                label="Why is it late?"
                required={reasonNeeded}
                optional={!reasonNeeded}
                value={lateReason}
                error={fields.category}
                onChange={(e) => (setLateReason(e.target.value), clear('category'))}
              >
                <option value="">Select a reason</option>
                {CARRIER_REASON_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </SelectField>
            </>
          )}
          <div>
            <label htmlFor={reasonId} className="mb-1.5 block text-sm font-semibold text-ink-soft">
              Reason <span className="font-normal text-ink-muted">(shown to the shipper)</span>
            </label>
            <textarea
              id={reasonId}
              rows={3}
              maxLength={PROBLEM_MAX}
              value={reason}
              onChange={(e) => (setReason(e.target.value), clear('reason'))}
              aria-invalid={fields.reason ? true : undefined}
              aria-describedby={`${reasonId}-count`}
              className={AREA}
            />
            <p id={`${reasonId}-count`} className="mt-1 text-xs text-ink-muted">
              {reason.length} of {PROBLEM_MAX}
            </p>
            {fields.reason && (
              <p role="alert" className="mt-1 text-xs font-semibold text-tone-danger">
                {fields.reason}
              </p>
            )}
          </div>
        </>
      )}
      {step === 'pod' && (
        <>
          <div>
            <label htmlFor={`${reasonId}-pod`} className="mb-1.5 block text-sm font-semibold text-ink-soft">
              POD photo or PDF <span aria-hidden="true" className="text-attention">*</span>
            </label>
            <input
              id={`${reasonId}-pod`}
              type="file"
              accept={POD_ACCEPT}
              required
              data-testid="pod-file"
              aria-describedby={`${reasonId}-podh`}
              onChange={(e) => (setFile(e.target.files?.[0] ?? null), clear('photo'))}
              className="block w-full min-h-[44px] text-sm file:mr-3 file:min-h-[44px] file:rounded-btn file:border file:border-line-strong file:bg-surface file:px-3 file:font-semibold file:text-brand-dark"
            />
            <p id={`${reasonId}-podh`} className={`mt-1 text-xs ${fields.photo ? 'font-semibold text-tone-danger' : 'text-ink-muted'}`} role={fields.photo ? 'alert' : undefined}>
              {fields.photo || 'JPG, PNG, WebP or PDF, up to 5 MB. On a phone you can take the photo now.'}
            </p>
          </div>
          <TextField label="Remarks" optional value={remarks} maxLength={300} onChange={(e) => setRemarks(e.target.value)} />
        </>
      )}
      <div className="flex gap-2">
        <Button type="submit" loading={busy} className="flex-1">
          {step === 'pod' ? 'Upload POD' : step === 'problem' ? 'Send report' : 'Save'}
        </Button>
        <Button variant="secondary" onClick={cancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

interface StepsProps {
  trip: DriverTrip;
  /** Called after an update: refresh the trip. `said` is a short line for the chat. */
  onDone: (said: string) => void;
  /** The chat's look: same tap choices as the assistant. */
  chat?: boolean;
  /** Something else on the screen is the next step (Acknowledge): no primary button here. */
  quiet?: boolean;
  onError?: Result;
  /** Typed or spoken: do this step as if its choice was tapped (once, when shown). Same checks as a tap. */
  request?: { step: DriverStep; kind?: ProblemKind };
}

const DIRECT: Partial<Record<DriverStep, { type: 'REACHED_PICKUP' | 'LOADED' | 'REACHED_DROP'; said: string }>> = {
  reachedPickup: { type: 'REACHED_PICKUP', said: 'Reached pickup' },
  loaded: { type: 'LOADED', said: 'Loaded, on the road' },
  reachedDrop: { type: 'REACHED_DROP', said: 'Reached drop' },
};

/** Only the updates the API allows right now. Reached pickup, loaded and reached drop send at once; the rest ask what they need. */
export function TripSteps({ trip, onDone, chat = false, quiet = false, request }: StepsProps) {
  const { busy, run } = useOneAtATime();
  const [open, setOpen] = useState<DriverStep | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<ProblemKind | undefined>(undefined);
  const asked = useRef(false);
  const steps = allowedSteps(trip);

  const tap = async (s: DriverStep) => {
    setError('');
    const direct = DIRECT[s];
    if (direct) {
      const msg = await run(() => sendEvent(trip.id, direct.type));
      return msg ? setError(msg) : onDone(direct.said);
    }
    setOpen(s);
  };

  useEffect(() => {
    if (!request || asked.current) return;
    asked.current = true;
    if (!steps.includes(request.step)) return;
    setKind(request.kind);
    void tap(request.step);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (steps.length === 0)
    return (
      <p data-testid="no-steps" className="text-sm text-ink-muted">
        Nothing to update right now.
      </p>
    );

  return (
    <div className="flex flex-col gap-2.5">
      {error && (
        <p role="alert" className="rounded-card border border-tone-danger-line bg-tone-danger-bg px-3 py-2 text-sm font-semibold text-tone-danger-ink">
          {error}
        </p>
      )}
      {open ? (
        <StepForm
          trip={trip}
          step={open}
          initialKind={kind}
          cancel={() => setOpen(null)}
          done={(said) => {
            setOpen(null);
            onDone(said);
          }}
        />
      ) : (
        <div role="group" aria-label="Update this trip" className={chat ? 'flex flex-wrap gap-[5px]' : 'flex flex-col gap-2'}>
          {steps.map((s) =>
            chat ? (
              <button key={s} type="button" disabled={busy} onClick={() => tap(s)} data-testid={`step-${s}`} className={optionClass(false)}>
                {STEP_LABELS[s]}
              </button>
            ) : (
              <Button
                key={s}
                variant={s === 'problem' ? 'ghost' : s === steps[0] && !quiet ? 'primary' : 'secondary'}
                disabled={busy}
                onClick={() => tap(s)}
                data-testid={`step-${s}`}
                className="min-h-[48px] w-full !text-base"
              >
                {STEP_LABELS[s]}
              </Button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
