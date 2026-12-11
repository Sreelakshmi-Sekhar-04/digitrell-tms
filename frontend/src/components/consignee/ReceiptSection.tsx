'use client';

import { useEffect, useRef, useState } from 'react';
import { api, uploadFile } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { Section } from '@/components/portal/PortalBits';
import { useToast } from '@/components/ui/Toast';
import { ReceiptForm } from './ReceiptForm';
import { ReceiptSummary } from './ShipmentSections';
import type { ConsigneeShipment } from '@/types/consignee.types';

/** "Your receipt": ready note, confirm-receipt form, the recorded receipt and supporting photos. */
export function ReceiptSection({ s, onChange }: { s: ConsigneeShipment; onChange: (s: ConsigneeShipment) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'ready' | 'photo' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (window.location.hash === '#receipt' && s.canConfirmReceipt) setOpen(true);
  }, [s.canConfirmReceipt]);

  const ready = async () => {
    setBusy('ready');
    try {
      const r = await api<{ shipment: ConsigneeShipment }>(`/consignee/shipments/${s.id}/ready`, {
        method: 'POST',
        json: {},
      });
      onChange(r.shipment);
      toast({ tone: 'success', title: 'Noted. The carrier can see you are ready.' });
    } catch (e) {
      toast({ tone: 'error', title: formErrors(e).message });
    } finally {
      setBusy(null);
    }
  };
  const addPhoto = async (file: File | undefined) => {
    if (!file) return;
    setBusy('photo');
    try {
      const r = await uploadFile<{ shipment: ConsigneeShipment }>(`/consignee/shipments/${s.id}/files`, file).promise;
      onChange(r.shipment);
      toast({ tone: 'success', title: 'Photo added' });
    } catch (e) {
      toast({ tone: 'error', title: formErrors(e).message });
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const canPhoto = s.canConfirmReceipt || !!s.receiptDetail;
  const readyDone = s.timeline.some((t) => t.action === 'CONSIGNEE_READY');

  return (
    <Section title="Your receipt">
      <div id="receipt" className="flex scroll-mt-20 flex-col gap-4">
        {s.receiptDetail && <ReceiptSummary s={s} />}
        {!s.receiptDetail && !s.canConfirmReceipt && (
          <p className="text-sm text-ink-muted">You can confirm receipt once the truck reaches you.</p>
        )}
        {s.canMarkReady && !s.canConfirmReceipt && (
          <div>
            {readyDone && (
              <p className="mb-2 text-sm text-ink-soft">
                You told the carrier you are ready. You can send this again if things change.
              </p>
            )}
            <Button variant="secondary" loading={busy === 'ready'} onClick={ready}>
              We&apos;re ready to receive
            </Button>
          </div>
        )}
        {s.canConfirmReceipt && !open && (
          <Button onClick={() => setOpen(true)} className="w-full sm:w-auto sm:self-start">
            Confirm receipt
          </Button>
        )}
        {s.canConfirmReceipt && open && <ReceiptForm s={s} onDone={onChange} />}
        {canPhoto && (
          <div>
            <p className="mb-2 text-xs text-ink-muted">
              Photos of shortage or damage help the shipper. JPG, PNG, WebP or PDF, up to 5 MB.
            </p>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="sr-only"
              tabIndex={-1}
              aria-label="Choose a photo to upload"
              onChange={(e) => addPhoto(e.target.files?.[0])}
            />
            <Button variant="secondary" loading={busy === 'photo'} onClick={() => fileRef.current?.click()}>
              Add photo
            </Button>
          </div>
        )}
      </div>
    </Section>
  );
}
