'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { FormError } from '@/hooks/useDrawerForm';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { ConsigneeLocation } from '@/types/master.types';

type Form = Record<'name' | 'line1' | 'line2' | 'area' | 'city' | 'district' | 'state' | 'postalCode' | 'contactName' | 'contactPhone' | 'instructions', string>;
const EMPTY: Form = { name: '', line1: '', line2: '', area: '', city: '', district: '', state: '', postalCode: '', contactName: '', contactPhone: '', instructions: '' };
const toForm = (l: ConsigneeLocation): Form => ({
  name: l.name,
  line1: l.line1,
  line2: l.line2 ?? '',
  area: l.area ?? '',
  city: l.city,
  district: l.district ?? '',
  state: l.state ?? '',
  postalCode: l.postalCode ?? '',
  contactName: l.contactName ?? '',
  contactPhone: l.contactPhone ?? '',
  instructions: l.instructions ?? '',
});

/** A consignee's delivery locations: list, add, edit, deactivate. Each one is a saved drop address for bookings. */
export function ConsigneeLocations({
  consigneeId,
  locations,
  canManage,
  onChanged,
}: {
  consigneeId: string;
  locations: ConsigneeLocation[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<ConsigneeLocation | 'new' | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const open = (l: ConsigneeLocation | 'new') => {
    setEditing(l);
    setForm(l === 'new' ? EMPTY : toForm(l));
    setErrors({});
    setFormError('');
  };
  const call = async (method: string, path: string, json: unknown, done: string) => {
    setBusy(true);
    setFormError('');
    try {
      await api(`/consignees/${consigneeId}/locations${path}`, { method, json });
      toast({ tone: 'success', title: done });
      setEditing(null);
      onChanged();
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };
  const f = (k: keyof Form, label: string, extra: Record<string, unknown> = {}) => (
    <TextField
      label={label}
      value={form[k]}
      onChange={(e) => {
        setForm({ ...form, [k]: e.target.value });
        setErrors({ ...errors, [k]: '' });
      }}
      error={errors[k]}
      autoComplete="off"
      {...extra}
    />
  );

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-ink-muted">
        Places where this consignee receives goods. Pick one when booking; its address becomes the drop.
      </p>
      {locations.length === 0 && editing !== 'new' && <p className="text-sm">No delivery locations yet.</p>}
      {locations.map((l) => (
        <div key={l.id} className={`rounded-xl border border-line px-3.5 py-3 text-sm ${l.isActive ? '' : 'text-ink-muted'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{l.name}</strong>
            <span className="flex items-center gap-2">
              {!l.isActive && <Chip tone="neutral">Deactivated</Chip>}
              {canManage && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => open(l)}>
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => call('PATCH', `/${l.id}`, { isActive: !l.isActive }, l.isActive ? 'Location deactivated.' : 'Location reactivated.')}
                  >
                    {l.isActive ? 'Deactivate' : 'Reactivate'}
                  </Button>
                </>
              )}
            </span>
          </div>
          <div className="text-ink-muted">{[l.line1, l.line2, l.area, l.city, l.state, l.postalCode].filter(Boolean).join(', ')}</div>
          {l.instructions && <div className="mt-1 text-xs">{l.instructions}</div>}
        </div>
      ))}
      {editing && (
        <div className="flex flex-col gap-3 rounded-xl bg-brand-soft p-4">
          <h4 className="text-sm font-semibold">{editing === 'new' ? 'Add delivery location' : 'Edit delivery location'}</h4>
          <FormError message={formError} />
          {f('name', 'Location name', { required: true, placeholder: 'e.g. Kompally Store', help: 'Must be different from every other saved address of yours.' })}
          {f('line1', 'Address line 1', { required: true })}
          {f('line2', 'Address line 2', { optional: true })}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {f('area', 'Area', { optional: true })}
            {f('city', 'City', { required: true })}
            {f('district', 'District', { optional: true })}
            {f('state', 'State', { optional: true })}
            {f('postalCode', 'PIN code', { optional: true, inputMode: 'numeric' })}
            {f('contactName', 'Contact at this location', { optional: true })}
            {f('contactPhone', 'Contact mobile', { optional: true, inputMode: 'tel' })}
          </div>
          {f('instructions', 'Delivery instructions', { optional: true, placeholder: 'Gate, dock, receiving hours' })}
          <div className="flex gap-2">
            <Button
              loading={busy}
              onClick={() =>
                editing === 'new'
                  ? call('POST', '', form, 'Location added.')
                  : call('PATCH', `/${editing.id}`, form, 'Location saved.')
              }
            >
              Save location
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {canManage && !editing && (
        <Button variant="secondary" className="self-start" onClick={() => open('new')}>
          Add delivery location
        </Button>
      )}
    </div>
  );
}
