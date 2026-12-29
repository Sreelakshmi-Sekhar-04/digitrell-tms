'use client';

import { useState, type ReactNode } from 'react';
import { ewbErrorText, useEwbCall } from '@/hooks/useEwbCall';
import { dateTimeIST } from '@/utils/date.utils';
import { ERR_BOX } from '@/constants/carrier.constants';
import { EWB_CANCEL_REASONS, EWB_EXTEND_REASONS, EWB_VEHICLE_REASONS } from '@/constants/eway.constants';
import type { EwbBill } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';

type Reasons = readonly (readonly [string, string])[];

/** Shared frame: error line, fields, and a Cancel + confirm pair. The confirm button locks while the call runs. */
function Frame({
  title,
  onClose,
  confirm,
  busy,
  error,
  onConfirm,
  children,
  disabled,
}: {
  title: string;
  onClose: () => void;
  confirm: string;
  busy: boolean;
  error: ReturnType<typeof useEwbCall>['error'];
  onConfirm: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Dialog
      open
      title={title}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button loading={busy} disabled={busy || disabled} onClick={onConfirm}>
            {confirm}
          </Button>
        </>
      }
    >
      {error && (
        <p role="alert" className={`${ERR_BOX} !mb-0`}>
          {ewbErrorText(error)}
        </p>
      )}
      <div className="flex flex-col gap-3">{children}</div>
    </Dialog>
  );
}

const reasonOptions = (list: Reasons) =>
  list.map(([c, l]) => (
    <option key={c} value={c}>
      {l}
    </option>
  ));

/** Update Part-B: the vehicle on an existing e-way bill (a truck change, a breakdown or a transhipment). */
export function UpdateVehicleDialog({
  loadId,
  bills,
  truckNumber,
  onClose,
  onDone,
}: {
  loadId: string;
  /** The bills to update (one dialog run per bill, in order). */
  bills: EwbBill[];
  truckNumber: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const call = useEwbCall();
  const [i, setI] = useState(0);
  const bill = bills[i];
  const [vehicleNo, setVehicleNo] = useState((truckNumber ?? '').replace(/\s/g, '').toUpperCase());
  const [reasonCode, setReasonCode] = useState(bill?.vehicleNo ? 'BREAKDOWN' : 'FIRST_TIME');
  const [remark, setRemark] = useState('');
  const [fromPlace, setFromPlace] = useState('');
  const [fromStateCode, setFromStateCode] = useState('');
  if (!bill) return null;
  const submit = async () => {
    const r = await call.run(`/carrier/loads/${loadId}/eway/${bill.id}/vehicle`, 'POST', {
      vehicleNo,
      reasonCode,
      remark: remark || undefined,
      fromPlace,
      fromStateCode,
    });
    if (!r) return;
    toast({ tone: 'success', title: `Vehicle updated on e-way bill ${bill.number}.` });
    onDone();
    if (i + 1 < bills.length) {
      setI(i + 1);
      setReasonCode('BREAKDOWN');
    } else onClose();
  };
  const f = call.error?.fields ?? {};
  return (
    <Frame
      title={`Update vehicle${bills.length > 1 ? ` (${i + 1} of ${bills.length})` : ''}`}
      onClose={onClose}
      confirm="Update vehicle"
      busy={call.busy}
      error={call.error}
      onConfirm={submit}
    >
      <p className="text-sm text-ink-muted">
        E-way bill {bill.number}
        {bill.vehicleNo ? ` is on ${bill.vehicleNo}.` : ' has no vehicle yet.'}
      </p>
      <TextField
        label="Vehicle number"
        required
        value={vehicleNo}
        onChange={(e) => setVehicleNo(e.target.value.replace(/\s/g, '').toUpperCase().slice(0, 14))}
        error={f.vehicleNo}
        placeholder="KL01AB1234"
      />
      <SelectField label="Reason" required value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} error={f.reasonCode}>
        {reasonOptions(EWB_VEHICLE_REASONS)}
      </SelectField>
      <TextField label="Remark" optional maxLength={200} value={remark} onChange={(e) => setRemark(e.target.value)} error={f.remark} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label="Changed at (place)"
          required
          maxLength={60}
          value={fromPlace}
          onChange={(e) => setFromPlace(e.target.value)}
          error={f.fromPlace}
        />
        <TextField
          label="State code"
          required
          inputMode="numeric"
          value={fromStateCode}
          onChange={(e) => setFromStateCode(e.target.value.replace(/\D/g, '').slice(0, 2))}
          error={f.fromStateCode}
          help="2 digits, e.g. 32 for Kerala"
        />
      </div>
    </Frame>
  );
}

/** Cancel an e-way bill: only in the first 24 hours. A hand-entered one must be cancelled on the portal. */
export function CancelEwbDialog({
  loadId,
  bill,
  onClose,
  onDone,
}: {
  loadId: string;
  bill: EwbBill;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const call = useEwbCall();
  const [reasonCode, setReasonCode] = useState('DATA_ENTRY_MISTAKE');
  const [remark, setRemark] = useState('');
  const submit = async () => {
    const r = await call.run(`/carrier/loads/${loadId}/eway/${bill.id}/cancel`, 'POST', { reasonCode, remark });
    if (!r) return;
    toast({ tone: 'success', title: `E-way bill ${bill.number} cancelled.` });
    onDone();
    onClose();
  };
  const f = call.error?.fields ?? {};
  const tooLate = call.error?.code === 'EWB_CANCEL_WINDOW_CLOSED';
  return (
    <Frame
      title="Cancel e-way bill"
      onClose={onClose}
      confirm={bill.source === 'MANUAL' ? 'Mark as void' : 'Cancel e-way bill'}
      busy={call.busy}
      error={call.error}
      onConfirm={submit}
      disabled={tooLate}
    >
      <p className="text-sm text-ink-muted">
        E-way bill {bill.number}. An e-way bill can be cancelled only within 24 hours of generating it, and not after the
        goods are verified on the road.
      </p>
      {bill.cancelNote && (
        <p role="note" className="rounded-lg bg-tone-action-bg px-3 py-2 text-sm font-semibold text-[#6B2E08]">
          {bill.cancelNote}
        </p>
      )}
      <SelectField label="Reason" required value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} error={f.reasonCode}>
        {reasonOptions(EWB_CANCEL_REASONS)}
      </SelectField>
      <TextField label="Remark" required maxLength={200} value={remark} onChange={(e) => setRemark(e.target.value)} error={f.remark} />
    </Frame>
  );
}

/** Extend validity: only from 8 hours before to 8 hours after expiry, from where the vehicle is now. */
export function ExtendEwbDialog({
  loadId,
  bill,
  onClose,
  onDone,
}: {
  loadId: string;
  bill: EwbBill;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const call = useEwbCall();
  const [reasonCode, setReasonCode] = useState('OTHERS');
  const [remark, setRemark] = useState('');
  const [remainingKm, setRemainingKm] = useState('');
  const [fromPlace, setFromPlace] = useState('');
  const [fromPincode, setFromPincode] = useState('');
  const [fromStateCode, setFromStateCode] = useState('');
  const submit = async () => {
    const r = await call.run(`/carrier/loads/${loadId}/eway/${bill.id}/extend`, 'POST', {
      reasonCode,
      remark,
      remainingKm: remainingKm ? Number(remainingKm) : undefined,
      fromPlace,
      fromPincode,
      fromStateCode,
    });
    if (!r) return;
    toast({ tone: 'success', title: `E-way bill ${bill.number} extended.` });
    onDone();
    onClose();
  };
  const f = call.error?.fields ?? {};
  return (
    <Frame
      title="Extend e-way bill"
      onClose={onClose}
      confirm="Extend validity"
      busy={call.busy}
      error={call.error}
      onConfirm={submit}
    >
      <p className="text-sm text-ink-muted">
        E-way bill {bill.number}
        {bill.validUntil ? `, valid till ${dateTimeIST(bill.validUntil)}` : ''}. It can be extended only between 8 hours
        before and 8 hours after expiry.
      </p>
      <SelectField label="Reason" required value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} error={f.reasonCode}>
        {reasonOptions(EWB_EXTEND_REASONS)}
      </SelectField>
      <TextField label="Remark" required maxLength={200} value={remark} onChange={(e) => setRemark(e.target.value)} error={f.remark} />
      <TextField
        label="Remaining distance (km)"
        required
        inputMode="numeric"
        value={remainingKm}
        onChange={(e) => setRemainingKm(e.target.value.replace(/\D/g, '').slice(0, 4))}
        error={f.remainingKm}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <TextField label="Place now" required maxLength={60} value={fromPlace} onChange={(e) => setFromPlace(e.target.value)} error={f.fromPlace} />
        <TextField
          label="Pincode"
          required
          inputMode="numeric"
          value={fromPincode}
          onChange={(e) => setFromPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          error={f.fromPincode}
        />
        <TextField
          label="State code"
          required
          inputMode="numeric"
          value={fromStateCode}
          onChange={(e) => setFromStateCode(e.target.value.replace(/\D/g, '').slice(0, 2))}
          error={f.fromStateCode}
        />
      </div>
    </Frame>
  );
}

/** Consolidate: one consolidated e-way bill for two or more active bills riding on the same vehicle. */
export function ConsolidateDialog({
  loadId,
  bills,
  onClose,
  onDone,
}: {
  loadId: string;
  bills: EwbBill[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const call = useEwbCall();
  const [picked, setPicked] = useState<string[]>([]);
  const [fromPlace, setFromPlace] = useState('');
  const [fromStateCode, setFromStateCode] = useState('');
  const vehicles = new Set(bills.filter((b) => picked.includes(b.id)).map((b) => b.vehicleNo));
  const mixed = vehicles.size > 1;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const submit = async () => {
    const r = await call.run(`/carrier/loads/${loadId}/eway/consolidate`, 'POST', {
      ewbIds: picked,
      fromPlace: fromPlace || undefined,
      fromStateCode: fromStateCode || undefined,
    });
    if (!r) return;
    toast({ tone: 'success', title: 'Consolidated e-way bill created.' });
    onDone();
    onClose();
  };
  const f = call.error?.fields ?? {};
  return (
    <Frame
      title="Consolidate e-way bills"
      onClose={onClose}
      confirm="Consolidate"
      busy={call.busy}
      error={call.error}
      onConfirm={submit}
      disabled={picked.length < 2 || mixed}
    >
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm text-ink-muted">Choose two or more active bills on the same vehicle.</legend>
        {bills.map((b) => (
          <label key={b.id} className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-line-faint px-3 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={picked.includes(b.id)} onChange={() => toggle(b.id)} />
            <span className="min-w-0 break-all">
              <span className="font-semibold">{b.number}</span> · {b.vehicleNo}
              {b.invoiceNumber ? ` · invoice ${b.invoiceNumber}` : ''}
            </span>
          </label>
        ))}
      </fieldset>
      {mixed && (
        <p role="alert" className="text-sm font-semibold text-[#7A1616]">
          These bills are on different vehicles. Choose bills on one vehicle.
        </p>
      )}
      {f.ewbIds && (
        <p role="alert" className="text-sm font-semibold text-[#7A1616]">
          {f.ewbIds}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label="Vehicle is at" optional maxLength={60} value={fromPlace} onChange={(e) => setFromPlace(e.target.value)} error={f.fromPlace} />
        <TextField
          label="State code"
          optional
          inputMode="numeric"
          value={fromStateCode}
          onChange={(e) => setFromStateCode(e.target.value.replace(/\D/g, '').slice(0, 2))}
          error={f.fromStateCode}
        />
      </div>
    </Frame>
  );
}
