'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { dateTimeIST } from '@/utils/date.utils';
import { rupees } from '@/utils/format.utils';
import { ERR_BOX } from '@/constants/carrier.constants';
import type { AdvanceMode, AdvancePurpose, AdvanceRow, TripMoney } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { Chip, type Tone } from '@/components/ui/Chip';
import { ChoiceChips, fromRupeeInput, toRupeeInput } from '@/components/ui/Choice';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';

const PURPOSES: { value: AdvancePurpose; label: string }[] = [
  { value: 'DIESEL', label: 'Diesel' },
  { value: 'TOLL', label: 'Toll' },
  { value: 'FOOD', label: 'Food' },
  { value: 'LOADING', label: 'Loading' },
  { value: 'OTHER', label: 'Other' },
];
const PURPOSE_LABEL = Object.fromEntries(PURPOSES.map((p) => [p.value, p.label]));

const STATUS_UI: Record<string, { label: string; tone: Tone }> = {
  PAID: { label: 'Paid', tone: 'success' },
  PENDING_APPROVAL: { label: 'Waiting for approval', tone: 'action' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[12px] font-semibold text-ink-muted">{label}</div>
      <div className={`break-words ${strong ? 'text-[19px] font-bold' : 'text-[15px] font-semibold'}`}>{value}</div>
    </div>
  );
}

/** Cancel (while waiting) or reverse (once paid) one advance, with a reason. */
function RowAction({ a, onDone }: { a: AdvanceRow; onDone: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState<AdvanceMode>('CASH');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reversing = a.canReverse;
  if (!a.canCancel && !a.canReverse) return null;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setErrors({});
    try {
      await api(`/carrier/advances/${a.id}/${reversing ? 'reverse' : 'cancel'}`, {
        method: 'POST',
        json: reversing ? { reason, mode, reference: reference || undefined } : { reason },
      });
      toast({
        tone: 'success',
        title: reversing ? 'Advance reversed.' : 'Advance cancelled.',
        text: reversing ? 'A reversal entry was added; the original stays on record.' : undefined,
      });
      setOpen(false);
      onDone();
    } catch (err) {
      const f = formErrors(err);
      setErrors(f.fields);
      setError(f.message);
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        {reversing ? 'Reverse' : 'Cancel advance'}
      </Button>
    );
  return (
    <form onSubmit={submit} noValidate className="mt-2 flex w-full flex-col gap-3 rounded-xl bg-canvas p-3">
      {error && !Object.keys(errors).length && (
        <p role="alert" className={ERR_BOX}>
          {error}
        </p>
      )}
      <TextField
        label={reversing ? 'Why are you reversing it' : 'Why are you cancelling it'}
        required
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={errors.reason}
      />
      {reversing && (
        <>
          <ChoiceChips
            label="How the money came back"
            required
            value={mode}
            onChange={(v) => setMode(v as AdvanceMode)}
            options={[
              { value: 'CASH', label: 'Cash' },
              { value: 'UPI', label: 'UPI' },
            ]}
            error={errors.mode}
          />
          <TextField
            label="Reference"
            optional
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            error={errors.reference}
          />
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={reversing ? 'danger' : 'secondary'} loading={busy}>
          {reversing ? 'Reverse advance' : 'Cancel advance'}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Back
        </Button>
      </div>
    </form>
  );
}

function AdvanceItem({ a, reversed, onDone }: { a: AdvanceRow; reversed: boolean; onDone: () => void }) {
  const ui = STATUS_UI[a.status] ?? { label: a.status, tone: 'neutral' as Tone };
  const isReversal = a.kind === 'REVERSAL';
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3" data-testid="advance-row">
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-[15px] font-semibold ${isReversal ? 'text-tone-danger' : ''}`}>
            {isReversal ? '−' : ''}
            {rupees(a.amount)}
          </span>
          {isReversal ? <Chip tone="billing">Reversal</Chip> : <Chip tone={ui.tone}>{ui.label}</Chip>}
          {reversed && <Chip tone="neutral">Reversed</Chip>}
        </div>
        <div className="mt-1 break-words text-[13px] text-ink-muted">
          {PURPOSE_LABEL[a.purpose] ?? a.purpose} · {a.mode === 'UPI' ? `UPI${a.upiIdUsed ? ` to ${a.upiIdUsed}` : ''}` : 'Cash'}
          {a.reference ? ` · Ref ${a.reference}` : ''}
        </div>
        <div className="break-words text-[13px] text-ink-muted">
          {a.createdBy ? `By ${a.createdBy}` : ''}
          {a.approvedBy ? ` · Approved by ${a.approvedBy}` : ''} · {dateTimeIST(a.paidAt ?? a.createdAt)}
        </div>
        {a.note && <div className="break-words text-[13px] text-ink-soft">{a.note}</div>}
        {a.status === 'REJECTED' && a.rejectReason && (
          <div className="break-words text-[13px] text-tone-danger">Rejected: {a.rejectReason}</div>
        )}
        {a.status === 'CANCELLED' && a.cancelReason && (
          <div className="break-words text-[13px] text-ink-muted">Cancelled: {a.cancelReason}</div>
        )}
      </div>
      <RowAction a={a} onDone={onDone} />
    </li>
  );
}

/** Trip money and driver advances for one shipment (carrier only). Shown once a truck and driver are assigned. */
export function DriverAdvanceCard({ tripId }: { tripId: string }) {
  const toast = useToast();
  const res = useApi<TripMoney>(`/carrier/loads/${tripId}/money`);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState<AdvancePurpose>('DIESEL');
  const [mode, setMode] = useState<AdvanceMode | ''>('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (res.loading && !res.data) return <Skeleton lines={4} />;
  if (res.error || !res.data)
    return (
      <Card className="p-5">
        <h2 className="text-[17px] font-semibold">Trip money</h2>
        <p role="alert" className="mt-2 text-sm text-ink-muted">
          {res.error ?? 'Could not load trip money.'}
        </p>
        <Button variant="secondary" className="mt-3" onClick={res.reload}>
          Try again
        </Button>
      </Card>
    );
  const m = res.data;
  const upiOk = !!m.driver?.upiVerified;
  const chosen: AdvanceMode = mode || (upiOk ? 'UPI' : 'CASH');
  const amt = fromRupeeInput(amount) ?? 0;
  const needsApproval = !m.ownerBypass && m.approvalAbove != null && m.approvalBase + amt > m.approvalAbove && amt > 0;
  const reversedIds = new Set(m.advances.filter((a) => a.kind === 'REVERSAL' && a.reversesId).map((a) => a.reversesId));

  const reset = () => {
    setAmount('');
    setPurpose('DIESEL');
    setMode('');
    setReference('');
    setNote('');
    setErrors({});
    setError('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const local: Record<string, string> = {};
    if (!amt) local.amount = 'Enter the advance amount in rupees.';
    else if (amt > m.available) local.amount = `At most ${rupees(m.available)} is available.`;
    if (chosen === 'UPI' && !reference.trim()) local.reference = 'Enter the UPI reference (UTR) of the payment.';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const out = await api<{ approvalRequired: boolean }>(`/carrier/loads/${tripId}/advances`, {
        method: 'POST',
        json: { amount: amt, purpose, mode: chosen, reference: reference.trim() || undefined, note: note.trim() || undefined },
      });
      toast(
        out.approvalRequired
          ? { tone: 'success', title: 'Sent for approval.', text: 'The owner or accounts will approve it before it counts as paid.' }
          : { tone: 'success', title: 'Advance recorded.', text: `${rupees(amt)} to ${m.driver?.name ?? 'the driver'}.` },
      );
      reset();
      setOpen(false);
      res.reload();
    } catch (err) {
      const f = formErrors(err);
      setErrors(f.fields);
      setError(f.message);
      res.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5" data-testid="driver-advance-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold">Trip money</h2>
          <p className="text-[13px] text-ink-muted">Private to your company. The shipper never sees this.</p>
        </div>
        {m.canGive && !open && <Button onClick={() => setOpen(true)}>Give advance</Button>}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        <Stat label="Invoice amount" value={rupees(m.invoiceAmount)} strong />
        <Stat label={`Advance cap${m.advancePct != null ? ` (${m.advancePct}%)` : ''}`} value={rupees(m.advanceCap)} />
        <Stat label="Advances paid" value={rupees(m.advancesPaid)} />
        <Stat label="Waiting for approval" value={rupees(m.advancesPending)} />
        <Stat label="Available" value={rupees(m.available)} strong />
        {m.expenses != null && <Stat label="Driver expenses" value={rupees(m.expenses)} />}
        {m.driverBalance != null && <Stat label="Driver balance" value={rupees(m.driverBalance)} />}
        {m.margin != null && <Stat label="Margin (invoice − expenses)" value={rupees(m.margin)} />}
      </div>

      {!m.canGive && m.reasonCannotGive && <p className="mt-3 text-[13px] text-ink-muted">{m.reasonCannotGive}</p>}

      {open && m.canGive && (
        <form onSubmit={submit} noValidate className="mt-4 flex flex-col gap-4 rounded-xl border border-line-faint p-4">
          <h3 className="text-[15px] font-semibold">Give advance to {m.driver?.name}</h3>
          {error && !Object.keys(errors).length && (
            <p role="alert" className={ERR_BOX}>
              {error}
            </p>
          )}
          {error && Object.keys(errors).length > 0 && errors.amount == null && errors.reference == null && (
            <p role="alert" className={ERR_BOX}>
              {error}
            </p>
          )}
          <TextField
            label="Amount (₹)"
            required
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(toRupeeInput(e.target.value))}
            error={errors.amount}
            help={`${rupees(m.available)} available of ${rupees(m.advanceCap)} cap`}
          />
          <ChoiceChips
            label="What is it for"
            required
            value={purpose}
            onChange={(v) => setPurpose(v as AdvancePurpose)}
            options={PURPOSES}
            error={errors.purpose}
          />
          <ChoiceChips
            label="How are you paying"
            required
            value={chosen}
            onChange={(v) => setMode(v as AdvanceMode)}
            options={[
              { value: 'UPI', label: 'UPI', disabled: !upiOk, title: upiOk ? undefined : 'Driver has no verified UPI ID' },
              { value: 'CASH', label: 'Cash' },
            ]}
            error={errors.mode}
          />
          {chosen === 'UPI' && upiOk ? (
            <p className="text-[13px] text-ink-soft">
              Pay to the driver&apos;s verified UPI ID: <span className="break-all font-semibold">{m.driver?.upiId}</span>
            </p>
          ) : (
            !upiOk && (
              <p className="text-[13px] text-ink-muted">
                Driver has no verified UPI — use Cash or{' '}
                <Link href="/carrier/fleet" className="font-semibold text-brand-dark underline">
                  verify in Fleet
                </Link>
                .
              </p>
            )
          )}
          <TextField
            label={chosen === 'UPI' ? 'UPI reference (UTR)' : 'Reference'}
            required={chosen === 'UPI'}
            optional={chosen !== 'UPI'}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            error={errors.reference}
          />
          <TextField label="Note" optional value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} />
          {needsApproval && (
            <p role="status" className="rounded-xl border border-line-strong bg-tone-action-bg px-4 py-3 text-sm font-semibold text-tone-action">
              Needs approval by Owner/Accounts. Advances on this shipment would pass {rupees(m.approvalAbove)}, so it stays
              &quot;waiting for approval&quot; until they approve it.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>
              {needsApproval ? 'Send for approval' : 'Record advance'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                reset();
                setOpen(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      <h3 className="mt-5 text-[15px] font-semibold">Advances</h3>
      {m.advances.length === 0 ? (
        <p className="mt-1 text-sm text-ink-muted">No advances on this shipment yet.</p>
      ) : (
        <ul className="mt-1 divide-y divide-line-faint">
          {m.advances.map((a) => (
            <AdvanceItem key={a.id} a={a} reversed={reversedIds.has(a.id)} onDone={res.reload} />
          ))}
        </ul>
      )}
    </Card>
  );
}
