import { useState } from 'react';
import { istDate, istLocal } from '@/utils/date.utils';
import { tripRequest } from '@/utils/trip.utils';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { TextField } from '@/components/ui/Field';
import { MaterialsField } from '@/components/bookings/MaterialsField';
import { invoicesBody } from '@/utils/eway.utils';
import { declaredKg, materialsBody, rowsFromLines } from '@/utils/booking.utils';
import { useToast } from '@/components/ui/Toast';
import type { TripPanelProps } from '@/types/trip.types';

export function EditBookingDrawer({
  trip,
  open,
  onClose,
  onChanged,
}: TripPanelProps & { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const initial = {
    pickupDate: trip.pickupDate ?? '',
    weightTonnes: trip.weightTonnes != null ? String(trip.weightTonnes) : '',
    materials: rowsFromLines(trip.materials, trip.material),
    oversized: trip.oversized ?? false,
    receiverContact: trip.receiverContact ?? '',
    reference: trip.reference ?? '',
    notes: trip.notes ?? '',
    /** '' = not changed here: it then moves with the pickup date. */
    expectedDeliveryAt: '',
  };
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const dateChanged = form.pickupDate !== initial.pickupDate;
  const saved = trip.expectedDeliveryAt ? istLocal(trip.expectedDeliveryAt) : '';
  // What will be saved when the field is left alone: the current time, moved by as many days as the pickup.
  const moved =
    saved && dateChanged && form.pickupDate && initial.pickupDate
      ? new Date(Date.parse(`${saved}Z`) + Date.parse(form.pickupDate) - Date.parse(initial.pickupDate)).toISOString().slice(0, 16)
      : saved;
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };
  const clearErrors = (match: (key: string) => boolean) =>
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !match(k))));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body: Record<string, unknown> = {
      receiverContact: form.receiverContact || null,
      reference: form.reference || null,
      notes: form.notes || null,
    };
    if (form.expectedDeliveryAt) body.expectedDeliveryAt = form.expectedDeliveryAt;
    if (trip.edit.load)
      Object.assign(body, {
        pickupDate: form.pickupDate,
        weightTonnes: form.weightTonnes,
        materials: materialsBody(form.materials, form.oversized),
        invoices: invoicesBody(form.materials),
        oversized: form.oversized,
      });
    const r = await tripRequest(`/trips/${trip.id}`, body, 'PATCH');
    setBusy(false);
    if (!r.ok) {
      setErrors(r.fields);
      setFormError(r.message);
      return;
    }
    toast({
      tone: 'success',
      title: 'Shipment updated.',
      text:
        dateChanged && trip.edit.requotes
          ? 'Offers restart from the lowest contract rate for the new date.'
          : undefined,
    });
    onClose();
    onChanged();
  };

  return (
    <Drawer
      open={open}
      title={`Edit ${trip.number}`}
      subtitle="Pickup, drop and truck type can't change; cancel and rebook for that."
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      onClose={onClose}
      onSubmit={save}
      footer={
        <Button type="submit" loading={busy}>
          Save changes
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
      {!trip.edit.load && (
        <p className="rounded-card bg-tone-progress-bg px-4 py-3 text-sm text-tone-progress-ink">
          Date, weight and materials are fixed once a carrier is awarded.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField
          label="Pickup date"
          type="date"
          min={istDate()}
          disabled={!trip.edit.load}
          value={form.pickupDate}
          onChange={(e) => set('pickupDate', e.target.value)}
          error={errors.pickupDate}
        />
        <TextField
          label="Weight (tonnes)"
          inputMode="decimal"
          disabled={!trip.edit.load}
          value={form.weightTonnes}
          onChange={(e) => set('weightTonnes', e.target.value.replace(/[^\d.,]/g, ''))}
          error={errors.weightTonnes}
        />
      </div>
      <TextField
        label="Expected delivery"
        type="datetime-local"
        disabled={!!trip.delivery}
        value={form.expectedDeliveryAt || moved}
        onChange={(e) => set('expectedDeliveryAt', e.target.value)}
        error={errors.expectedDeliveryAt}
        help={
          trip.delivery
            ? 'Delivered: this time is fixed.'
            : dateChanged && !form.expectedDeliveryAt
              ? 'Moves with the pickup date. The carrier is told.'
              : 'The carrier is told when you change it.'
        }
      />
      <MaterialsField
        materials={form.materials}
        oversized={form.oversized}
        onChange={(rows) => set('materials', rows)}
        onOversizedChange={(v) => set('oversized', v)}
        errors={errors}
        clearErrors={clearErrors}
        disabled={!trip.edit.load}
        declaredKg={declaredKg(form.weightTonnes, 't')}
      />
      {dateChanged && trip.edit.requotes && (
        <p role="status" className="rounded-card bg-tone-action-bg px-4 py-3 text-sm text-tone-action-ink">
          Changing the pickup date restarts the offers from the lowest contract rate valid on the new date. Offers made
          so far are cleared. If no carrier has a contract rate for that date, the change is refused.
        </p>
      )}
      <TextField
        label="Receiver contact"
        optional
        value={form.receiverContact}
        onChange={(e) => set('receiverContact', e.target.value)}
        error={errors.receiverContact}
      />
      <TextField
        label="Your reference"
        optional
        value={form.reference}
        onChange={(e) => set('reference', e.target.value)}
        error={errors.reference}
      />
      <TextField
        label="Notes for carrier"
        optional
        value={form.notes}
        onChange={(e) => set('notes', e.target.value)}
        error={errors.notes}
      />
    </Drawer>
  );
}
