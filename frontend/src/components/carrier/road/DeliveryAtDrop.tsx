'use client';

import { useState } from 'react';
import { useCall } from '@/hooks/useCall';
import { ERR_BOX } from '@/constants/carrier.constants';
import { REFUSAL_CATEGORIES } from '@/constants/delivery.constants';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { DeliveryCodeField } from '@/components/carrier/road/DeliveryCodeField';
import { PhotoPicker, withPhotos } from '@/components/carrier/road/PhotoPicker';

/**
 * At the drop: count what was received (good, damaged, missing must add up to the packages booked), enter the
 * receiver's delivery code and mark delivered. Or, when the consignee refuses the goods or to sign the LR, record
 * the refusal: the trip goes on hold and the shipper decides what happens next.
 */
export function DeliveryAtDrop({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const x = load.execution!;
  const c = useCall(onDone);
  const [good, setGood] = useState('');
  const [damaged, setDamaged] = useState('0');
  const [missing, setMissing] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [otp, setOtp] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [refusing, setRefusing] = useState(false);
  const post = (path: string, body: unknown, ok: string) => c.run(`/carrier/loads/${load.id}/${path}`, body, ok);
  const total = [good, damaged, missing].reduce((s, v) => s + (Number(v) || 0), 0);

  if (refusing) return <RefusalForm load={load} onDone={onDone} onCancel={() => setRefusing(false)} />;

  return (
    <div>
      <h3 className="mb-2 text-sm font-bold">Delivered</h3>
      {c.error && (
        <p role="alert" className={`${ERR_BOX} mb-3`}>
          {c.error}
        </p>
      )}
      <DeliveryCodeField
        code={x.deliveryCode}
        value={otp}
        onChange={setOtp}
        error={c.fields.otp}
        busy={c.busy}
        onResend={() => post('delivery-code', {}, 'A new code was sent to the receiver.')}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <TextField
          label="Units in good order"
          required
          inputMode="numeric"
          value={good}
          error={c.fields.goodQty}
          onChange={(e) => setGood(e.target.value)}
        />
        <TextField
          label="Damaged"
          required
          inputMode="numeric"
          value={damaged}
          error={c.fields.damagedQty}
          onChange={(e) => setDamaged(e.target.value)}
        />
        <TextField
          label="Missing"
          required
          inputMode="numeric"
          value={missing}
          error={c.fields.shortQty}
          onChange={(e) => setMissing(e.target.value)}
        />
      </div>
      {x.booked != null && (
        <p className={`mt-1 text-xs ${total === x.booked ? 'text-ink-muted' : 'font-semibold text-[#7A4A00]'}`}>
          Booked: {x.booked} units. Entered: {total}.
          {total !== x.booked ? ' Good + damaged + missing must equal the units booked.' : ''}
        </p>
      )}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label="Remarks"
          optional
          value={remarks}
          error={c.fields.remarks}
          onChange={(e) => setRemarks(e.target.value)}
          placeholder="e.g. 5 cartons crushed, 20 short"
        />
        <PhotoPicker label="Photos of damage" photos={photos} onChange={setPhotos} testId="delivery-photos" />
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        The consignee signs the LR with the counts actually received. Damage or missing units send the POD to the
        shipper for review.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button
          loading={c.busy}
          onClick={() =>
            post(
              'delivered',
              withPhotos(
                {
                  goodQty: good,
                  damagedQty: damaged,
                  shortQty: missing,
                  remarks: remarks || undefined,
                  otp: otp || undefined,
                },
                photos,
              ),
              'Delivered. Next: upload the signed LR as the POD.',
            )
          }
        >
          Mark delivered
        </Button>
        <Button variant="ghost" onClick={() => setRefusing(true)}>
          Consignee refused delivery
        </Button>
      </div>
    </div>
  );
}

function RefusalForm({ load, onDone, onCancel }: { load: LoadDetail; onDone: () => void; onCancel: () => void }) {
  const c = useCall(onDone);
  const [category, setCategory] = useState('');
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  return (
    <div className="rounded-xl border border-line-faint p-4">
      <h3 className="text-sm font-bold">Consignee refused delivery</h3>
      <p className="mb-3 mt-1 text-xs text-ink-muted">
        Record why the consignee would not take the goods or sign the LR. Nothing is marked delivered; the trip goes on
        hold and the shipper decides: deliver again, return to the consignor, or hold. Keep the goods on the truck.
      </p>
      {c.error && (
        <p role="alert" className={`${ERR_BOX} mb-3`}>
          {c.error}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField
          label="Why"
          required
          value={category}
          error={c.fields.category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">Choose…</option>
          {REFUSAL_CATEGORIES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="What the consignee said"
          required
          value={reason}
          error={c.fields.reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <TextField
          label="Remarks"
          optional
          value={remarks}
          error={c.fields.remarks}
          onChange={(e) => setRemarks(e.target.value)}
        />
        <PhotoPicker label="Photos" photos={photos} onChange={setPhotos} testId="refusal-photos" />
      </div>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button
          variant="danger"
          loading={c.busy}
          onClick={() =>
            c.run(
              `/carrier/loads/${load.id}/refused`,
              withPhotos({ category, reason, remarks: remarks || undefined }, photos),
              'Refusal recorded. The shipper has been told.',
            )
          }
        >
          Record refusal
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Back
        </Button>
      </div>
    </div>
  );
}
