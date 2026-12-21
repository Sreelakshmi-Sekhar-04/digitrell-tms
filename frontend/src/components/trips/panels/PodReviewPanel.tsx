import { useState } from 'react';
import { useTripAction } from '@/hooks/useTripAction';
import { rupees } from '@/utils/format.utils';
import { openShipperPodPhoto } from '@/utils/document.utils';
import { STORED_POD_PHOTO } from '@/constants/trip.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { ChoiceChips, fromRupeeInput, toRupeeInput } from '@/components/ui/Choice';
import type { TripDetail, TripPanelProps } from '@/types/trip.types';
import { DeliveryPhotos } from '@/components/trips/DeliveryPhotos';
import { CONFIRMED_BY_LABEL } from '@/constants/delivery.constants';

/** "Received 480 good, 5 damaged, 15 missing of 500 booked. Consignee: “…”." */
function Received({ d }: { d: TripDetail['delivery'] }) {
  if (!d) return null;
  const parts = [`${d.goodQty ?? 0} good`];
  if (d.damagedQty) parts.push(`${d.damagedQty} damaged`);
  if (d.shortQty) parts.push(`${d.shortQty} missing`);
  return (
    <>
      Received {parts.join(', ')}
      {d.booked != null ? ` of ${d.booked} booked` : ''}.
      {d.consigneeRemarks ? ` Consignee: “${d.consigneeRemarks}”.` : ''}
      {d.confirmedBy ? ` ${CONFIRMED_BY_LABEL[d.confirmedBy] ?? ''}.` : ''}
    </>
  );
}

/** Delivered: wait for the POD photo, or review a POD that shows a problem and raise a claim. */
export function PodReviewPanel({ trip, onChanged }: TripPanelProps) {
  const { busy, run } = useTripAction(onChanged);
  const d = trip.delivery;
  const pod = trip.documents.find((x) => x.kind === 'POD');
  const remarks = trip.activity.find((a) => a.action === 'POD_RECEIVED')?.text;
  const open = trip.claims.filter((c) => c.status === 'RAISED');
  const short = !d?.damagedQty && !!d?.shortQty;
  const [form, setForm] = useState({
    kind: short ? 'SHORTAGE' : 'DAMAGE',
    qty: String((short ? d?.shortQty : d?.damagedQty) || ''),
    unitValue: '',
    description: d?.remarks ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const amount = (Number(form.qty) || 0) * (fromRupeeInput(form.unitValue) ?? 0);

  if (!pod) {
    return (
      <Card className="p-5">
        <h2 className="text-lg font-semibold">Delivered · waiting for the POD photo</h2>
        <p className="mt-1.5 text-sm text-ink-muted">
          <Received d={d} /> The driver has been asked for a photo of the signed LR.
        </p>
        <DeliveryPhotos side="shipper" tripId={trip.id} photos={trip.deliveryPhotos} />
      </Card>
    );
  }

  const raise = async () => {
    setErrors(
      await run(
        'claim',
        `/trips/${trip.id}/claims`,
        { ...form, unitValue: fromRupeeInput(form.unitValue) },
        { title: 'Claim raised.', text: 'The carrier is asked to accept or dispute it.' },
      ),
    );
  };

  return (
    <Card className="border-[#E9C9A0] p-5">
      <div className="flex flex-wrap justify-between gap-3">
        <h2 className="text-lg font-semibold">Delivered · POD needs a look</h2>
        <Chip tone="action">Your decision</Chip>
      </div>
      <p className="mt-1.5 text-sm text-ink-muted">
        <Received d={d} /> {remarks}
      </p>
      <DeliveryPhotos side="shipper" tripId={trip.id} photos={trip.deliveryPhotos} />
      <div className="mt-4 flex flex-wrap items-start gap-4">
        {pod.fileUrl === STORED_POD_PHOTO ? (
          <button
            type="button"
            onClick={() => openShipperPodPhoto(trip.id)}
            className="flex h-[200px] w-[160px] items-center justify-center rounded-btn border border-dashed border-[#A7B4B0] bg-[#EEF2F1] text-center text-xs font-semibold text-ink-muted underline"
          >
            View POD photo
          </button>
        ) : pod.fileUrl ? (
          <a
            href={pod.fileUrl}
            target="_blank"
            rel="noreferrer"
            className="flex h-[200px] w-[160px] items-center justify-center rounded-btn border border-dashed border-[#A7B4B0] bg-[#EEF2F1] text-center text-xs text-ink-muted underline"
          >
            Open signed LR photo
          </a>
        ) : (
          <div className="flex h-[200px] w-[160px] items-center justify-center rounded-btn border border-dashed border-[#A7B4B0] bg-[#EEF2F1] p-3 text-center text-xs text-ink-muted">
            Signed LR photo (LR {pod.number})
          </div>
        )}
        <div className="flex min-w-[260px] flex-1 flex-col gap-3">
          {open.map((c) => (
            <p key={c.id} className="rounded-xl bg-tone-progress-bg px-3.5 py-2.5 text-sm text-[#0B3F60]">
              Claim {c.number} raised for {rupees(c.amount)}. It stays open while you accept the POD.
            </p>
          ))}
          {open.length === 0 && (
            <div className="flex flex-col gap-3 rounded-xl bg-brand-soft p-4">
              <ChoiceChips
                label="Claim for"
                options={[
                  { value: 'DAMAGE', label: 'Damage' },
                  { value: 'SHORTAGE', label: 'Shortage' },
                ]}
                value={form.kind}
                onChange={(v) => setForm({ ...form, kind: v })}
              />
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label="Units"
                  required
                  inputMode="numeric"
                  value={form.qty}
                  onChange={(e) => {
                    setForm({ ...form, qty: e.target.value.replace(/\D/g, '') });
                    setErrors({ ...errors, qty: '' });
                  }}
                  error={errors.qty}
                />
                <TextField
                  label="Value of one unit (₹)"
                  required
                  inputMode="numeric"
                  value={form.unitValue}
                  onChange={(e) => {
                    setForm({ ...form, unitValue: toRupeeInput(e.target.value) });
                    setErrors({ ...errors, unitValue: '' });
                  }}
                  error={errors.unitValue}
                  help="From your invoice to the buyer."
                />
              </div>
              <TextField
                label="What is wrong"
                required
                value={form.description}
                onChange={(e) => {
                  setForm({ ...form, description: e.target.value });
                  setErrors({ ...errors, description: '' });
                }}
                error={errors.description}
              />
              <Button className="self-start" onClick={raise} loading={busy === 'claim'}>
                Raise claim {amount > 0 ? rupees(amount) : ''}
              </Button>
            </div>
          )}
          <Button
            variant="secondary"
            className="self-start"
            loading={busy === 'accept'}
            onClick={() =>
              run(
                'accept',
                `/trips/${trip.id}/pod/accept`,
                {},
                { title: 'POD accepted.', text: 'The carrier can now invoice this shipment.' },
              )
            }
          >
            {open.length ? 'Accept POD' : 'Accept POD, no claim'}
          </Button>
        </div>
      </div>
    </Card>
  );
}
