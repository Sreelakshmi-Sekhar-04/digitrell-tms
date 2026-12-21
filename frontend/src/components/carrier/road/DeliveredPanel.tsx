'use client';

import { useState } from 'react';
import { useCall } from '@/hooks/useCall';
import { useCanRun } from '@/hooks/useCanRun';
import { ERR_BOX } from '@/constants/carrier.constants';
import { dateTimeIST } from '@/utils/date.utils';
import { checkDocFile } from '@/utils/carrier-doc.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { ClaimsList } from '@/components/carrier/road/ClaimsList';
import { DeliveryPhotos } from '@/components/trips/DeliveryPhotos';

/** Delivered: upload the signed POD; once it is with the shipper, show where it stands. */
export function DeliveredPanel({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const canRun = useCanRun();
  const x = load.execution!;
  const c = useCall(onDone);
  const [lr, setLr] = useState(x.pod?.lrNumber ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [photoErr, setPhotoErr] = useState('');
  const [remarks, setRemarks] = useState('');
  const uploaded = !!x.pod?.uploaded;
  const pick = (f: File | undefined) => {
    if (preview) URL.revokeObjectURL(preview);
    setPreview('');
    setPhotoErr('');
    if (!f) return setPhoto(null);
    const bad = checkDocFile(f);
    if (bad) {
      setPhoto(null);
      return setPhotoErr(bad);
    }
    setPhoto(f);
    if (f.type.startsWith('image/')) setPreview(URL.createObjectURL(f));
  };
  const submit = () => {
    const fd = new FormData();
    fd.append('lrNumber', lr);
    if (remarks) fd.append('remarks', remarks);
    if (photo) fd.append('photo', photo);
    return c.run(`/carrier/loads/${load.id}/pod`, fd, 'POD uploaded. The shipper can see it.');
  };
  return (
    <Card className="p-5">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-bold">Delivered{x.deliveredAt ? ` · ${dateTimeIST(x.deliveredAt)}` : ''}</h2>
        <Chip tone="success">Delivered</Chip>
      </div>
      <p className="text-sm text-ink-muted">
        {x.goodQty ?? 0} received in good order{x.damagedQty ? `, ${x.damagedQty} damaged` : ''}
        {x.shortQty ? `, ${x.shortQty} missing` : ''}
        {x.deliveryRemarks ? ` · ${x.deliveryRemarks}` : ''}
        {x.consigneeRemarks ? ` · Consignee: “${x.consigneeRemarks}”` : ''}.
      </p>
      <DeliveryPhotos side="carrier" tripId={load.id} photos={x.photos} />
      {uploaded ? (
        <p className="mt-3 text-sm font-semibold" data-testid="pod-status">
          POD uploaded.{' '}
          {x.pod?.accepted ? 'The shipper accepted it.' : 'The shipper reviews it and accepts it by their rule.'}
        </p>
      ) : canRun ? (
        <div className="mt-4 rounded-xl border border-line-faint p-4">
          <h3 className="mb-2 text-base font-bold">Upload the signed POD</h3>
          {c.error && (
            <p role="alert" className={ERR_BOX}>
              {c.error}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <TextField
              label="LR number on the signed copy"
              required
              value={lr}
              error={c.fields.lrNumber}
              onChange={(e) => setLr(e.target.value)}
            />
            <TextField
              label="Remarks on the copy"
              optional
              value={remarks}
              error={c.fields.remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
            <div>
              <label className="mb-1 block text-sm font-semibold">
                Take or upload photo <span className="font-normal text-ink-muted">(optional)</span>
              </label>
              <input
                type="file"
                accept="image/*,application/pdf"
                capture="environment"
                data-testid="pod-photo"
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="block w-full text-sm"
              />
              {photo && <p className="mt-1 text-xs text-ink-muted">{photo.name}</p>}
              {preview && (
                <img
                  src={preview}
                  alt="Chosen POD photo"
                  className="mt-2 h-24 w-auto rounded-btn border border-line-faint object-cover"
                />
              )}
              {(photoErr || c.fields.photo) && (
                <p role="alert" className="mt-1 text-xs font-semibold text-[#7A1616]">
                  {photoErr || c.fields.photo}
                </p>
              )}
            </div>
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Photo of the receiver-signed LR. A clean POD whose LR number matches is accepted at once; remarks or damage
            send it to the shipper for review.
          </p>
          <Button className="mt-3" loading={c.busy} onClick={submit}>
            Upload POD
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">
          Waiting for the owner or traffic manager to upload the signed POD.
        </p>
      )}
      <ClaimsList load={load} onDone={onDone} />
    </Card>
  );
}
