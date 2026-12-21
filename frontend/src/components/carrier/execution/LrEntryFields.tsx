import { TextField } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import type { LoadSummary, LrEntry } from '@/types/carrier.types';

/** The LR fields the carrier fills in when issuing it, as typed. */
export interface LrEntryForm {
  ewayValidUntil: string;
  chargedWeightKg: string;
  branch: string;
  remarks: string;
}

export const lrEntryForm = (e?: Partial<LrEntry> | null): LrEntryForm => ({
  ewayValidUntil: e?.ewayValidUntil ?? '',
  chargedWeightKg: e?.chargedWeightKg != null ? String(e.chargedWeightKg) : '',
  branch: e?.branch ?? '',
  remarks: e?.remarks ?? '',
});

/** Request body part: empty fields are sent as empty so a reissue can clear them. */
export const lrEntryBody = (f: LrEntryForm, hasEway: boolean) => ({
  ...(hasEway ? { ewayValidUntil: f.ewayValidUntil } : {}),
  chargedWeightKg: f.chargedWeightKg,
  branch: f.branch,
  remarks: f.remarks,
});

/** Booked weights in kg. `actualKg` is the sum of the material lines, or null when any line has no weight. */
export interface LrWeights {
  declaredKg: number | null;
  actualKg: number | null;
}

export const lrWeights = (load: Pick<LoadSummary, 'weightTonnes' | 'materials'>): LrWeights => {
  const lines = load.materials ?? [];
  const complete = lines.length > 0 && lines.every((m) => m.weightKg != null && m.weightKg > 0);
  return {
    declaredKg: load.weightTonnes != null ? Math.round(load.weightTonnes * 1000) : null,
    actualKg: complete ? Math.round(lines.reduce((s, m) => s + (m.weightKg ?? 0), 0) * 100) / 100 : null,
  };
};

const kg = (n: number) => `${n.toLocaleString('en-IN')} kg`;

/** A warning when the charged weight is below what was booked (the actual weight, or the declared total if actual is incomplete); null when fine. */
export function lrWeightWarning(chargedStr: string, w: LrWeights): string | null {
  const charged = Number(chargedStr);
  if (!chargedStr || !Number.isFinite(charged) || charged <= 0) return null;
  if (w.actualKg != null) {
    return charged < w.actualKg
      ? `The charged weight (${kg(charged)}) is below the actual weight of the material lines (${kg(w.actualKg)}).`
      : null;
  }
  if (w.declaredKg != null && charged < w.declaredKg)
    return `The charged weight (${kg(charged)}) is below the declared total (${kg(w.declaredKg)}). The actual weight is not given for all lines, so it was compared with the declared total.`;
  return null;
}

/** Confirm before issuing an LR whose charged weight is below the booked weight. */
export function LrWeightConfirm({
  warning,
  onCancel,
  onConfirm,
  confirmLabel,
}: {
  warning: string | null;
  onCancel: () => void;
  onConfirm: () => void;
  confirmLabel: string;
}) {
  return (
    <Dialog
      open={!!warning}
      title="Charged weight is below the booked weight"
      onClose={onCancel}
      actions={
        <>
          <Button variant="secondary" data-autofocus onClick={onCancel}>
            Go back and change
          </Button>
          <Button onClick={onConfirm}>{confirmLabel}</Button>
        </>
      }
    >
      <p className="text-sm text-ink-muted">{warning} Issue the LR with this weight anyway?</p>
    </Dialog>
  );
}

/** E-way bill validity, charged weight, booking branch and remarks, printed on the LR. */
export function LrEntryFields({
  value,
  onChange,
  errors,
  disabled,
  hasEway,
  weights,
}: {
  value: LrEntryForm;
  onChange: (v: LrEntryForm) => void;
  errors: Record<string, string>;
  disabled?: boolean;
  /** An e-way bill number is typed: only then can its validity be given. */
  hasEway: boolean;
  /** The booked weights, shown read-only beside the charged weight. */
  weights: LrWeights;
}) {
  const set = (k: keyof LrEntryForm, v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <TextField
        label="E-way bill valid till"
        optional
        type="date"
        disabled={disabled || !hasEway}
        value={hasEway ? value.ewayValidUntil : ''}
        onChange={(e) => set('ewayValidUntil', e.target.value)}
        error={errors.ewayValidUntil}
        help={hasEway ? undefined : 'Enter the e-way bill number first.'}
      />
      <TextField
        label="Charged weight (kg)"
        optional
        inputMode="decimal"
        disabled={disabled}
        value={value.chargedWeightKg}
        onChange={(e) => set('chargedWeightKg', e.target.value.replace(/[^\d.]/g, '').slice(0, 9))}
        error={errors.chargedWeightKg}
        help={
          <span data-testid="booked-weights">
            Declared total: {weights.declaredKg != null ? kg(weights.declaredKg) : 'not given'}.
            <br />
            Actual weight (sum of material lines):{' '}
            {weights.actualKg != null ? kg(weights.actualKg) : 'not given for all lines'}.
            <br />
            For FTL, usually the truck capacity.
          </span>
        }
      />
      <TextField
        label="Booking branch"
        optional
        maxLength={40}
        disabled={disabled}
        value={value.branch}
        onChange={(e) => set('branch', e.target.value)}
        error={errors.branch}
        placeholder="e.g. Kochi"
      />
      <TextField
        label="Remarks"
        optional
        maxLength={200}
        disabled={disabled}
        value={value.remarks}
        onChange={(e) => set('remarks', e.target.value)}
        error={errors.remarks}
        placeholder="e.g. Keep dry. Seal no. 000123"
      />
    </div>
  );
}
