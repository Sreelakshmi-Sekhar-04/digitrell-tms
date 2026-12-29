import { useId } from 'react';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { toRupeeInput } from '@/components/ui/Choice';
import {
  DIMENSION_UNITS,
  MAX_MATERIALS,
  MAX_MATERIAL_NAME,
  PACKAGE_UNITS,
  emptyMaterial,
} from '@/constants/booking.constants';
import { Icon } from '@/components/ui/Icon';
import { hasEwayData } from '@/utils/eway.utils';
import { EwayFields } from '@/components/bookings/EwayFields';
import type { BookingHabitsData, MaterialRow } from '@/types/booking.types';
import { compareWeights, conflictingInvoices } from '@/utils/booking.utils';

interface Props {
  materials: MaterialRow[];
  oversized: boolean;
  onChange: (rows: MaterialRow[]) => void;
  onOversizedChange: (oversized: boolean) => void;
  /** Field errors from the API, keyed `materials.<row>.<field>` (and `materials`, `oversized`). */
  errors: Record<string, string>;
  /** Drops the errors whose key matches, once the person edits that part of the form. */
  clearErrors: (match: (key: string) => boolean) => void;
  disabled?: boolean;
  /** The declared total weight in kg (null when not typed yet); line weights are compared against it. */
  declaredKg?: number | null;
  /** Same state at pickup and drop (decides CGST+SGST or IGST); null when not known. */
  intrastate?: boolean | null;
  /** Usual goods from history: choosing one by name fills its empty quantity, unit and weight. */
  goods?: BookingHabitsData['goods'];
  /** The unit rows start with, so it still counts as "not chosen" when a known material brings its own. */
  lastUnit?: string;
  onGoodsWeight?: (tonnes: number) => void;
}

const MORE_FIELDS = [
  'length', 'width', 'height', 'dimUnit', 'weightKg', 'invoiceNo', 'invoiceDate', 'invoiceValue', 'hsnCode', 'uqc', 'quantity',
  'taxableValue', 'cgstRate', 'sgstRate', 'igstRate', 'cessRate',
];
const hasMore = (m: MaterialRow) =>
  [m.length, m.width, m.height, m.weightKg, m.invoiceNo, m.invoiceDate, m.invoiceValue].some(Boolean) || hasEwayData(m);

/**
 * The cargo: one row per material with its package count and unit, and the size of one package
 * (optional, required for oversized cargo). Numbers stay as typed; the API checks them.
 */
export function MaterialsField({
  materials,
  oversized,
  onChange,
  onOversizedChange,
  errors,
  clearErrors,
  disabled,
  declaredKg = null,
  intrastate = null,
  goods = [],
  lastUnit = '',
  onGoodsWeight,
}: Props) {
  const id = useId();
  const names = [...new Set(goods.map((g) => g.material))];
  // The history entry for a typed name (the most used one comes first), with the rest of the row filled from it.
  const usualFor = (name: string) => goods.find((g) => g.material.toLowerCase() === name.trim().toLowerCase());
  const fill = (i: number, name: string) => {
    const g = usualFor(name);
    if (!g) return edit(i, { name });
    const m = materials[i]!;
    const patch: Partial<MaterialRow> = { name };
    if (!m.packageQty && g.packageQty) {
      patch.packageQty = String(g.packageQty);
      if (g.packageUnit && (!m.packageUnit || m.packageUnit === lastUnit)) patch.packageUnit = g.packageUnit;
    }
    edit(i, patch);
    if (g.weightTonnes != null) onGoodsWeight?.(g.weightTonnes);
  };
  const weightCheck = compareWeights(materials, declaredKg);
  const invoiceClashes = conflictingInvoices(materials);
  const edit = (i: number, patch: Partial<MaterialRow>) => {
    onChange(materials.map((m, k) => (k === i ? { ...m, ...patch } : m)));
    clearErrors((k) => k === 'materials' || k.startsWith(`materials.${i}.`));
  };
  const remove = (i: number) => {
    onChange(materials.filter((_, k) => k !== i));
    clearErrors((k) => k.startsWith('materials')); // row numbers shift
  };
  const digits = (s: string) => s.replace(/[^\d]/g, '');
  const decimal = (s: string) => s.replace(/[^\d.,]/g, '');

  return (
    <fieldset className="flex flex-col gap-3" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium text-ink-soft">
        Materials
        <span aria-hidden="true" className="text-attention">
          {' '}
          *
        </span>
      </legend>
      {materials.map((m, i) => {
        const err = (f: string) => errors[`materials.${i}.${f}`];
        return (
          <div key={i} className="rounded-card border border-line p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_110px_150px]">
              <TextField
                label="Material name"
                required
                value={m.name}
                maxLength={MAX_MATERIAL_NAME}
                list={names.length ? `${id}-goods` : undefined}
                onChange={(e) => {
                  const name = e.target.value;
                  // Picked from the list, or typed in full with no longer name it could still become: fill now.
                  const picked = (e.nativeEvent as InputEvent).inputType === 'insertReplacementText' || !(e.nativeEvent instanceof InputEvent);
                  const longer = names.some((n) => n.length > name.length && n.toLowerCase().startsWith(name.toLowerCase()));
                  if (picked || !longer) fill(i, name);
                  else edit(i, { name });
                }}
                onBlur={() => usualFor(m.name) && !m.packageQty && fill(i, m.name)}
                error={err('name')}
                placeholder="e.g. Biscuits"
              />
              <TextField
                label="Qty"
                required
                inputMode="numeric"
                value={m.packageQty}
                onChange={(e) => edit(i, { packageQty: digits(e.target.value).slice(0, 6) })}
                error={err('packageQty')}
                placeholder="e.g. 500"
              />
              <SelectField
                label="Unit"
                required
                value={m.packageUnit}
                onChange={(e) => edit(i, { packageUnit: e.target.value })}
                error={err('packageUnit')}
              >
                <option value="">Choose</option>
                {PACKAGE_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </SelectField>
            </div>
            {/* Optional fields stay in the page but folded; open once they are needed, filled or wrong. */}
            <details
              className="group mt-2"
              open={oversized || hasMore(m) || MORE_FIELDS.some((f) => !!err(f)) || undefined}
            >
              <summary className="flex min-h-[30px] cursor-pointer select-none items-center gap-1.5 text-sm font-medium text-brand-dark touch:min-h-[44px]">
                <Icon name="chevron-right" size={14} className="transition-transform group-open:rotate-90" />
                Package size, invoice and e-way bill
                {!oversized && <span className="font-normal text-ink-muted">(optional)</span>}
              </summary>
              <div className="pt-2">
            <p className="mb-1.5 text-sm font-semibold text-ink-soft">
              Size of one package
              {oversized ? (
                <span aria-hidden="true" className="text-attention">
                  {' '}
                  *
                </span>
              ) : (
                <span className="font-normal text-ink-muted"> (optional)</span>
              )}
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(['length', 'width', 'height'] as const).map((f) => (
                <TextField
                  key={f}
                  label={f[0].toUpperCase() + f.slice(1)}
                  required={oversized}
                  inputMode="decimal"
                  value={m[f]}
                  onChange={(e) => edit(i, { [f]: decimal(e.target.value) })}
                  error={err(f)}
                />
              ))}
              <SelectField
                label="Unit"
                required={oversized}
                value={m.dimUnit}
                onChange={(e) => edit(i, { dimUnit: e.target.value })}
                error={err('dimUnit')}
              >
                {DIMENSION_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </SelectField>
            </div>
            <p className="mb-1.5 mt-3 text-sm font-semibold text-ink-soft">
              For the LR and e-way bill <span className="font-normal text-ink-muted">(optional)</span>
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <TextField
                label="Actual weight (kg)"
                inputMode="decimal"
                value={m.weightKg ?? ''}
                onChange={(e) => edit(i, { weightKg: decimal(e.target.value).slice(0, 9) })}
                error={err('weightKg')}
                placeholder="e.g. 14800"
              />
              <TextField
                label="Invoice no."
                value={m.invoiceNo ?? ''}
                maxLength={30}
                onChange={(e) => edit(i, { invoiceNo: e.target.value })}
                error={err('invoiceNo')}
                placeholder="e.g. SP/26/0871"
              />
              <TextField
                label="Invoice date"
                type="date"
                value={m.invoiceDate ?? ''}
                onChange={(e) => edit(i, { invoiceDate: e.target.value })}
                error={err('invoiceDate')}
              />
              <TextField
                label="Invoice value (₹)"
                inputMode="numeric"
                value={m.invoiceValue ?? ''}
                onChange={(e) => edit(i, { invoiceValue: toRupeeInput(e.target.value) })}
                error={err('invoiceValue')}
                placeholder="e.g. 18,40,000"
              />
            </div>
            <EwayFields
              row={m}
              onPatch={(patch) => edit(i, patch)}
              error={err}
              intrastate={intrastate}
              withHeader={!!m.invoiceNo?.trim()}
              disabled={disabled}
            />
              </div>
            </details>
            {materials.length > 1 && (
              <div className="mt-2.5 flex justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => remove(i)}
                  aria-label={`Remove material ${i + 1}`}
                >
                  Remove
                </Button>
              </div>
            )}
          </div>
        );
      })}
      {names.length > 0 && (
        <datalist id={`${id}-goods`}>
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      )}
      {errors.materials && (
        <p role="alert" className="text-xs font-semibold text-tone-danger">
          {errors.materials}
        </p>
      )}
      {weightCheck.kind !== 'none' && weightCheck.kind !== 'match' && (
        <p
          role={weightCheck.kind === 'over' ? 'alert' : 'status'}
          data-testid="weight-check"
          className={`text-xs font-semibold ${weightCheck.kind === 'over' ? 'text-tone-danger' : 'text-tone-action-ink'}`}
        >
          {weightCheck.message}
        </p>
      )}
      {invoiceClashes.length > 0 && (
        <p role="status" data-testid="invoice-check" className="text-xs font-semibold text-tone-action-ink">
          Invoice {invoiceClashes.join(', ')} appears on more than one line with a different date or value. Check it
          before you continue.
        </p>
      )}
      <div>
        <Button
          type="button"
          variant="secondary"
          disabled={materials.length >= MAX_MATERIALS}
          onClick={() => onChange([...materials, emptyMaterial()])}
        >
          + Add material
        </Button>
        {materials.length >= MAX_MATERIALS && (
          <span className="ml-3 text-xs text-ink-muted">Up to {MAX_MATERIALS} materials. Put the rest in notes.</span>
        )}
      </div>
      <label htmlFor={`${id}-oversized`} className="flex min-h-[36px] touch:min-h-[44px] items-start gap-3 text-sm">
        <input
          id={`${id}-oversized`}
          type="checkbox"
          checked={oversized}
          onChange={(e) => {
            onOversizedChange(e.target.checked);
            clearErrors((k) => k.startsWith('materials') || k === 'oversized');
          }}
          className="mt-0.5 h-[18px] w-[18px] accent-brand"
        />
        <span>
          <strong>Oversized / dimension-sensitive cargo</strong>
          <span className="block text-sm text-ink-muted">
            The carrier needs each package&apos;s length, width and height to pick a truck that fits.
          </span>
        </span>
      </label>
      {errors.oversized && (
        <p role="alert" className="text-xs font-semibold text-tone-danger">
          {errors.oversized}
        </p>
      )}
    </fieldset>
  );
}
