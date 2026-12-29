import { HsnInput } from '@/components/bookings/HsnInput';
import { SelectField, TextField } from '@/components/ui/Field';
import {
  EWB_DOC_TYPES,
  EWB_GST_RATES,
  EWB_SUB_SUPPLY_TYPES,
  EWB_SUPPLY_TYPES,
  EWB_TRANSACTION_TYPES,
  EWB_UQC,
} from '@/constants/eway.constants';
import type { MaterialRow } from '@/types/booking.types';
import { applySlab, hasEwayData, slabOf, withAmounts } from '@/utils/eway.utils';

interface Props {
  row: MaterialRow;
  /** Changes the line: the parent merges this patch into its row. */
  onPatch: (patch: Partial<MaterialRow>) => void;
  /** Field error by field name (the parent knows the key prefix). */
  error: (field: string) => string | undefined;
  /** Same state at pickup and drop: true, false, or null when unknown. Decides CGST+SGST or IGST. */
  intrastate: boolean | null;
  /** Show the invoice header fields (document type, supply type ...): only when the line has an invoice number. */
  withHeader?: boolean;
  disabled?: boolean;
  /** Open at the start even when empty. */
  open?: boolean;
}

const digits = (s: string, max: number) => s.replace(/[^\d]/g, '').slice(0, max);
const decimal = (s: string) => s.replace(/[^\d.,]/g, '');
const AMOUNTS = ['cgstAmount', 'sgstAmount', 'igstAmount', 'cessAmount'] as const;

/**
 * The optional e-way bill details of one cargo line, in a collapsible block: HSN, unit, quantity, taxable
 * value, GST rates and amounts (amounts fill themselves and can be changed), and the invoice's document,
 * supply and transaction types. Nothing here is required to book; the carrier asks for what is missing.
 */
export function EwayFields({ row, onPatch, error, intrastate, withHeader, disabled, open }: Props) {
  const e = (f: string) => error(f);
  /** Applies a change and refreshes the amounts when it moves the tax. */
  const edit = (patch: Partial<MaterialRow>, recompute = false) => {
    if (!recompute) return onPatch(patch);
    const next = withAmounts({ ...row, ...patch });
    onPatch({ ...patch, ...Object.fromEntries(AMOUNTS.map((k) => [k, next[k]])) });
  };
  const slab = row.gstSlab ?? slabOf(row);
  const slabList: string[] = EWB_GST_RATES.map(String);
  return (
    <details className="mt-3 rounded-btn border border-line-faint bg-canvas" open={open || hasEwayData(row)}>
      <summary className="min-h-[36px] touch:min-h-[44px] cursor-pointer select-none px-3 py-3 text-sm font-semibold text-ink-soft">
        E-way bill details <span className="font-normal text-ink-muted">(optional)</span>
      </summary>
      <fieldset className="grid grid-cols-2 gap-3 px-3 pb-3 sm:grid-cols-4" disabled={disabled}>
        <HsnInput
          value={row.hsnCode ?? ''}
          onChange={(code) => edit({ hsnCode: digits(code, 8) })}
          error={e('hsnCode')}
          hint={row.name}
          disabled={disabled}
        />
        <SelectField
          label="Quantity unit"
          value={row.uqc ?? ''}
          onChange={(ev) => edit({ uqc: ev.target.value })}
          error={e('uqc')}
        >
          <option value="">Choose</option>
          {EWB_UQC.map(([code, label]) => (
            <option key={code} value={code}>
              {code} - {label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Quantity"
          inputMode="decimal"
          value={row.quantity ?? ''}
          onChange={(ev) => edit({ quantity: decimal(ev.target.value) })}
          error={e('quantity')}
          placeholder="in the unit"
        />
        <TextField
          label="Taxable value (₹)"
          inputMode="decimal"
          value={row.taxableValue ?? ''}
          onChange={(ev) => edit({ taxableValue: decimal(ev.target.value) }, true)}
          error={e('taxableValue')}
        />
        <SelectField
          label="GST rate (%)"
          value={slabList.includes(slab) ? slab : ''}
          onChange={(ev) => onPatch(applySlab(row, ev.target.value, intrastate))}
          help={intrastate === false ? 'Other state: IGST' : intrastate ? 'Same state: CGST + SGST' : undefined}
        >
          <option value="">Choose</option>
          {slabList.map((r) => (
            <option key={r} value={r}>
              {r}%
            </option>
          ))}
        </SelectField>
        {(['cgst', 'sgst', 'igst', 'cess'] as const).map((p) => (
          <TextField
            key={p}
            label={`${p === 'cess' ? 'Cess' : p.toUpperCase()} rate (%)`}
            inputMode="decimal"
            value={row[`${p}Rate`] ?? ''}
            onChange={(ev) => edit({ [`${p}Rate`]: decimal(ev.target.value) }, true)}
            error={e(`${p}Rate`)}
          />
        ))}
        {(['cgst', 'sgst', 'igst', 'cess'] as const).map((p) => (
          <TextField
            key={p}
            label={`${p === 'cess' ? 'Cess' : p.toUpperCase()} amount (₹)`}
            inputMode="decimal"
            value={row[`${p}Amount`] ?? ''}
            onChange={(ev) => edit({ [`${p}Amount`]: decimal(ev.target.value) })}
            error={e(`${p}Amount`)}
            help={e(`${p}Amount`) ? undefined : 'Filled from rate; you can change it'}
          />
        ))}
        {withHeader && (
          <>
            <SelectField
              label="Document type"
              value={row.docType ?? ''}
              onChange={(ev) => edit({ docType: ev.target.value })}
            >
              <option value="">Choose</option>
              {EWB_DOC_TYPES.map(([c, l]) => (
                <option key={c} value={c}>
                  {l}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Supply type"
              value={row.supplyType ?? ''}
              onChange={(ev) => edit({ supplyType: ev.target.value })}
            >
              <option value="">Choose</option>
              {EWB_SUPPLY_TYPES.map(([c, l]) => (
                <option key={c} value={c}>
                  {l}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Sub-type"
              value={row.subSupplyType ?? ''}
              onChange={(ev) => edit({ subSupplyType: ev.target.value })}
            >
              <option value="">Choose</option>
              {EWB_SUB_SUPPLY_TYPES.map(([c, l]) => (
                <option key={c} value={c}>
                  {l}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Transaction type"
              value={row.transactionType ?? ''}
              onChange={(ev) => edit({ transactionType: ev.target.value })}
            >
              <option value="">Choose</option>
              {EWB_TRANSACTION_TYPES.map(([c, l]) => (
                <option key={c} value={c}>
                  {l}
                </option>
              ))}
            </SelectField>
          </>
        )}
      </fieldset>
    </details>
  );
}
