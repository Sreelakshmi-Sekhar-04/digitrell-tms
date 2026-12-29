'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { addressToForm } from '@/utils/master.utils';
import { ADDRESS_KIND_LABELS, EMPTY_ADDRESS_FORM, INDIAN_STATES } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { SelectField, TextField } from '@/components/ui/Field';
import { ChoiceChips } from '@/components/ui/Choice';
import { LocationField } from '@/components/carrier/road/LocationField';
import { useToast } from '@/components/ui/Toast';
import type { Address, AddressForm } from '@/types/master.types';

interface Props {
  /** The location to edit, 'new' to add one, or null when closed. */
  editing: Address | 'new' | null;
  /** Pre-fills a new location (e.g. the type when added from the booking form). */
  defaults?: Partial<AddressForm>;
  onClose: () => void;
  /** Called with the saved location (also after deactivating or reactivating). */
  onSaved: (a: Address) => void;
  /** Show Deactivate / Reactivate when editing (Master data only). */
  allowDeactivate?: boolean;
}

/**
 * Add or edit a location: where trucks load or unload and the company there (consignor at a pickup,
 * consignee at a delivery), with GSTIN, state and PIN code for the LR and e-way bill. The server checks the
 * GSTIN format and state, the mobile number and the 6-digit PIN code.
 */
export function LocationDrawer({ editing, defaults, onClose, onSaved, allowDeactivate }: Props) {
  const toast = useToast();
  const [form, setForm] = useState<AddressForm>(EMPTY_ADDRESS_FORM);
  const [initial, setInitial] = useState<AddressForm>(EMPTY_ADDRESS_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = editing && editing !== 'new' ? editing : null;

  useEffect(() => {
    if (!editing) return;
    const f = editing === 'new' ? { ...EMPTY_ADDRESS_FORM, ...defaults } : addressToForm(editing);
    setForm(f);
    setInitial(f);
    setErrors({});
    setFormError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const set = (k: keyof AddressForm, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };
  // A place picked in Location name or Street fills City and State when still empty
  // ("Ambattur, Chennai, Tamil Nadu" -> Chennai, Tamil Nadu; "Guntur, Andhra Pradesh" -> Guntur).
  const fillPlace = (label: string) => {
    const parts = label.split(', ');
    const city = parts.length >= 3 ? parts[1]! : parts[0]!;
    const state = INDIAN_STATES.find((s) => s.name.toLowerCase() === parts[parts.length - 1]?.toLowerCase())?.name;
    setForm((f) => ({ ...f, city: f.city.trim() ? f.city : city, state: f.state || state || '' }));
    setErrors((e) => ({ ...e, city: '', state: '' }));
  };

  const submit = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setFormError('');
    try {
      const out = await api<{ address: Address }>(current ? `/addresses/${current.id}` : '/addresses', {
        method: current ? 'PATCH' : 'POST',
        json: body,
      });
      toast({ tone: 'success', title: done });
      onSaved(out.address);
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    submit(
      { ...form, gstin: form.gstin.trim() || null },
      current ? 'Location saved.' : `${form.name || 'Location'} added.`,
    );
  };

  return (
    <Drawer
      open={editing !== null}
      title={current ? 'Edit location' : 'Add location'}
      subtitle="Pickup and delivery points with the company there. They appear as choices when you book and on the LR."
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button type="submit" loading={busy}>
            {current ? 'Save changes' : 'Save location'}
          </Button>
          {current && allowDeactivate && (
            <Button
              variant={current.isActive ? 'danger' : 'secondary'}
              disabled={busy}
              onClick={() =>
                submit(
                  { isActive: !current.isActive },
                  current.isActive ? `${current.name} deactivated.` : `${current.name} reactivated.`,
                )
              }
            >
              {current.isActive ? 'Deactivate' : 'Reactivate'}
            </Button>
          )}
        </>
      }
    >
      {formError && (
        <p
          role="alert"
          className="rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm font-semibold text-[#7A1616]"
        >
          {formError}
        </p>
      )}
      <LocationField
        label="Location name"
        required
        nameOnly
        value={form.name}
        onChange={(v) => set('name', v)}
        onPick={fillPlace}
        error={errors.name}
        placeholder="e.g. Ambattur DC"
      />
      <ChoiceChips
        label="Location type"
        required
        options={Object.entries(ADDRESS_KIND_LABELS).map(([value, label]) => ({ value, label }))}
        value={form.kind}
        onChange={(v) => set('kind', v)}
        error={errors.kind}
      />
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField
          label="Company / consignee name"
          required
          value={form.consigneeName}
          onChange={(e) => set('consigneeName', e.target.value)}
          error={errors.consigneeName}
          placeholder="e.g. Sunrise Foods Pvt Ltd"
        />
        <TextField
          label="GSTIN"
          help="Needed for e-way bills."
          optional
          value={form.gstin}
          onChange={(e) => set('gstin', e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 15))}
          error={errors.gstin}
          placeholder="e.g. 33AABCS1234F1Z5"
          autoCapitalize="characters"
        />
        <TextField
          label="Contact person"
          optional
          value={form.contactName}
          onChange={(e) => set('contactName', e.target.value)}
          error={errors.contactName}
        />
        <TextField
          label="Mobile number"
          optional
          inputMode="tel"
          value={form.contactPhone}
          onChange={(e) => set('contactPhone', e.target.value.replace(/[^\d+\s]/g, ''))}
          error={errors.contactPhone}
          placeholder="98765 43210"
          help="Gets the ETA and delivery code."
        />
      </div>
      <LocationField
        label="Street address"
        required
        value={form.line1}
        onChange={(v) => set('line1', v)}
        onPick={fillPlace}
        error={errors.line1}
        placeholder="Plot, street, area"
      />
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[1fr_1fr_120px]">
        <LocationField
          label="City"
          required
          nameOnly
          value={form.city}
          onChange={(v) => set('city', v)}
          onPick={fillPlace}
          error={errors.city}
          placeholder="e.g. Chennai"
        />
        <SelectField label="State" required value={form.state} onChange={(e) => set('state', e.target.value)} error={errors.state}>
          <option value="">Choose state</option>
          {INDIAN_STATES.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="PIN code"
          required
          inputMode="numeric"
          value={form.pincode}
          onChange={(e) => set('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
          error={errors.pincode}
          placeholder="600058"
        />
      </div>
    </Drawer>
  );
}
