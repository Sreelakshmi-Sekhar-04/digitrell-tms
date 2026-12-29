import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { SelectField, TextField } from '@/components/ui/Field';
import { fromRupeeInput, toRupeeInput } from '@/components/ui/Choice';
import { EwayFields } from '@/components/bookings/EwayFields';
import { emptyMaterial } from '@/constants/booking.constants';
import {
  EWB_DOC_TYPES,
  EWB_SUB_SUPPLY_TYPES,
  EWB_SUPPLY_TYPES,
  EWB_TRANSACTION_TYPES,
} from '@/constants/eway.constants';
import { useToast } from '@/components/ui/Toast';
import type { MaterialRow } from '@/types/booking.types';
import type { GoodsInvoiceView } from '@/types/trip.types';
import { rowTaxFields, slabOf, taxBody } from '@/utils/eway.utils';
import { tripRequest } from '@/utils/trip.utils';

const money = (n: number | null) => (n == null ? '' : toRupeeInput(String(n)));

/**
 * Fills in or corrects one invoice after award: header fields and the tax fields of its lines. Names,
 * package counts and weights are not editable here (cancel and rebook to change the cargo).
 */
export function InvoiceTaxDrawer({
  tripId,
  invoice,
  intrastate,
  onClose,
  onSaved,
}: {
  tripId: string;
  invoice: GoodsInvoiceView;
  intrastate: boolean | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const initial = {
    date: invoice.date ?? '',
    value: money(invoice.value),
    otherValue: money(invoice.otherValue),
    docType: invoice.docType ?? '',
    supplyType: invoice.supplyType ?? 'O',
    subSupplyType: invoice.subSupplyType ?? '',
    transactionType: invoice.transactionType ?? '',
    fromGstin: invoice.fromGstin ?? '',
    toGstin: invoice.toGstin ?? '',
    rows: invoice.materials.map(
      (m): MaterialRow => ({
        ...emptyMaterial(),
        name: m.name,
        ...rowTaxFields(m),
        gstSlab: slabOf({ ...emptyMaterial(), ...rowTaxFields(m) }),
      }),
    ),
  };
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };
  const select = (k: 'docType' | 'supplyType' | 'subSupplyType' | 'transactionType', label: string, list: readonly (readonly [string, string])[]) => (
    <SelectField label={label} value={form[k]} onChange={(e) => set(k, e.target.value)} error={errors[k]}>
      <option value="">Choose</option>
      {list.map(([c, l]) => (
        <option key={c} value={c}>
          {l}
        </option>
      ))}
    </SelectField>
  );

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await tripRequest(
      `/trips/${tripId}/goods-invoices/${invoice.id}`,
      {
        date: form.date,
        value: fromRupeeInput(form.value) ?? '',
        otherValue: fromRupeeInput(form.otherValue) ?? '',
        docType: form.docType,
        supplyType: form.supplyType,
        subSupplyType: form.subSupplyType,
        transactionType: form.transactionType,
        fromGstin: form.fromGstin.trim(),
        toGstin: form.toGstin.trim(),
        materials: form.rows.map((row, i) => ({ id: invoice.materials[i].id, ...taxBody(row) })),
      },
      'PATCH',
    );
    setBusy(false);
    if (!r.ok) {
      setErrors(r.fields);
      setFormError(r.message);
      return;
    }
    toast({ tone: 'success', title: 'Invoice details saved.', text: 'The carrier is told the data changed.' });
    onSaved();
  };

  return (
    <Drawer
      open
      wide
      title={`Invoice ${invoice.number}`}
      subtitle="Details for the e-way bill. The carrier uses these when it generates it."
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      onClose={onClose}
      onSubmit={save}
      footer={
        <Button type="submit" loading={busy}>
          Save details
        </Button>
      }
    >
      {formError && (
        <p
          role="alert"
          className="rounded-card border border-tone-danger-line bg-tone-danger-bg px-4 py-3 text-sm font-semibold text-tone-danger-ink"
        >
          {formError}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField label="Invoice date" optional type="date" value={form.date} onChange={(e) => set('date', e.target.value)} error={errors.date} />
        <TextField
          label="Invoice value (₹, with GST)"
          optional
          inputMode="numeric"
          value={form.value}
          onChange={(e) => set('value', toRupeeInput(e.target.value))}
          error={errors.value}
        />
        <TextField
          label="Other charges (₹)"
          optional
          inputMode="numeric"
          value={form.otherValue}
          onChange={(e) => set('otherValue', toRupeeInput(e.target.value))}
          error={errors.otherValue}
        />
        {select('docType', 'Document type', EWB_DOC_TYPES)}
        {select('supplyType', 'Supply type', EWB_SUPPLY_TYPES)}
        {select('subSupplyType', 'Sub-type', EWB_SUB_SUPPLY_TYPES)}
        {select('transactionType', 'Transaction type', EWB_TRANSACTION_TYPES)}
        <TextField
          label="From GSTIN"
          optional
          help="Empty uses the pickup location's GSTIN. Type URP if unregistered."
          value={form.fromGstin}
          onChange={(e) => set('fromGstin', e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 15))}
          error={errors.fromGstin}
        />
        <TextField
          label="To GSTIN"
          optional
          help="Empty uses the drop location's GSTIN. Type URP if unregistered."
          value={form.toGstin}
          onChange={(e) => set('toGstin', e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 15))}
          error={errors.toGstin}
        />
      </div>
      {form.rows.map((row, i) => (
        <div key={invoice.materials[i].id} className="rounded-card border border-line p-3.5">
          <p className="text-sm font-semibold">
            {row.name} <span className="font-normal text-ink-muted">· {invoice.materials[i].packageQty} {invoice.materials[i].packageUnit}</span>
          </p>
          <EwayFields
            row={row}
            open
            intrastate={intrastate}
            error={(f) => errors[`materials.${i}.${f}`]}
            onPatch={(patch) => {
              setForm((f) => ({ ...f, rows: f.rows.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));
              setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith(`materials.${i}.`))));
            }}
          />
        </div>
      ))}
    </Drawer>
  );
}
