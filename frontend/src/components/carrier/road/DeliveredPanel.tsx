'use client';

import { useState } from 'react';
import { useCall } from '@/hooks/useCall';
import { useCanRun } from '@/hooks/useCanRun';
import { ERR_BOX } from '@/constants/carrier.constants';
import { dateTimeIST } from '@/utils/date.utils';
import { checkDocFile } from '@/utils/carrier-doc.utils';
import { openProtectedFile } from '@/utils/driver.utils';
import { POD_STATUS_LABEL } from '@/constants/driver.constants';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { ClaimsList } from '@/components/carrier/road/ClaimsList';

/** Delivered: upload the signed POD; once it is with the shipper, show where it stands. */
export function DeliveredPanel({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const canRun = useCanRun();
  const x = load.execution!;
  const c = useCall(onDone);
  const [lr, setLr] = useState(x.pod?.lrNumber ?? '');
  const [pages, setPages] = useState<File[]>([]);
  const [photoErr, setPhotoErr] = useState('');
  const [remarks, setRemarks] = useState('');
  const doc = x.podDocs?.current ?? null;
  const rejected = doc?.status === 'REJECTED';
  const canUpload = x.podDocs ? x.podDocs.canUpload : !x.pod?.uploaded;
  const pick = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    const bad = files.map((f) => checkDocFile(f)).find(Boolean) ?? '';
    setPhotoErr(bad);
    setPages(bad ? [] : files);
  };
  const submit = () => {
    const fd = new FormData();
    fd.append('lrNumber', lr);
    if (remarks) fd.append('remarks', remarks);
    pages.forEach((f) => fd.append('files', f));
    return c.run(`/carrier/loads/${load.id}/pod`, fd, 'POD uploaded. It now waits for the shipper to verify it.');
  };
  return (
    <Card className="p-5">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-bold">Delivered{x.deliveredAt ? ` · ${dateTimeIST(x.deliveredAt)}` : ''}</h2>
        <Chip tone="success">Delivered</Chip>
      </div>
      <p className="text-sm text-ink-muted">
        {x.goodQty ?? 0} received in good order{x.damagedQty ? `, ${x.damagedQty} damaged` : ''}
        {x.deliveryRemarks ? ` · ${x.deliveryRemarks}` : ''}.
      </p>
      {doc && (
        <div className="mt-3 text-sm" data-testid="pod-status">
          <p className="font-semibold">
            POD {POD_STATUS_LABEL[doc.status] ?? doc.status}
            {doc.status === 'PENDING_VERIFICATION' && ': the shipper checks it and approves or rejects it.'}
          </p>
          {rejected && (
            <p className="mt-1 text-tone-danger">
              Rejected{doc.rejectReason ? `: ${doc.rejectReason}` : ''}. Upload a clearer copy below.
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap gap-2">
            {doc.pages.map((p, i) => (
              <Button
                key={p.id}
                size="sm"
                variant="secondary"
                onClick={() => openProtectedFile(`/carrier/loads/${load.id}/files/${p.id}`).catch(() => undefined)}
              >
                View page {i + 1}
              </Button>
            ))}
          </div>
        </div>
      )}
      {!canUpload ? null : canRun ? (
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
              <label htmlFor="pod-files" className="mb-1 block text-sm font-semibold">
                Photos or PDF pages <span className="font-normal text-ink-muted">(one file per page)</span>
              </label>
              <input
                id="pod-files"
                type="file"
                multiple
                accept="image/*,application/pdf"
                data-testid="pod-photo"
                onChange={(e) => pick(e.target.files)}
                className="block w-full text-sm"
              />
              {pages.length > 0 && <p className="mt-1 text-xs text-ink-muted">{pages.length} page(s) chosen.</p>}
              {(photoErr || c.fields.files) && (
                <p role="alert" className="mt-1 text-xs font-semibold text-[#7A1616]">
                  {photoErr || c.fields.files}
                </p>
              )}
            </div>
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Pages of the receiver-signed LR. Uploading does not approve it: a shipper user verifies the POD or rejects it
            with a reason, and then you upload it again.
          </p>
          <Button className="mt-3" loading={c.busy} disabled={!pages.length || !!photoErr} onClick={submit}>
            {rejected ? 'Upload POD again' : 'Upload POD'}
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
