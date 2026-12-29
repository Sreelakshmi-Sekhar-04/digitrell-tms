'use client';

import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { PhotoPicker, withPhotos } from '@/components/carrier/road/PhotoPicker';

interface LinkInfo {
  number: string;
  lrNumber: string | null;
  shipper: string;
  carrier: string | null;
  truckNumber: string | null;
  driverName: string | null;
  receiver: { name: string; city: string } | null;
  returnToConsignor: boolean;
  materials: { name: string; packageQty: number; packageUnit: string }[];
  booked: number | null;
}

/**
 * Public: the consignee's one-time delivery link from the SMS (no login). They count what arrived, note damage or
 * missing units with photos, and confirm receipt. This marks the shipment delivered; the link then stops working.
 */
export default function DeliveryLinkPage({ params }: { params: { token: string } }) {
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [good, setGood] = useState('');
  const [damaged, setDamaged] = useState('0');
  const [missing, setMissing] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api<LinkInfo>(`/delivery-links/${params.token}`)
      .then((r) => {
        setInfo(r);
        if (r.booked != null) setGood(String(r.booked));
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.body.message : "Can't open this link right now."));
  }, [params.token]);

  const total = [good, damaged, missing].reduce((s, v) => s + (Number(v) || 0), 0);

  const submit = async () => {
    setBusy(true);
    setErrors({});
    setFormError('');
    try {
      const body = withPhotos(
        { goodQty: good, damagedQty: damaged, shortQty: missing, remarks: remarks || undefined },
        photos,
      );
      await api(`/delivery-links/${params.token}/confirm`, {
        method: 'POST',
        ...(body instanceof FormData ? { body } : { json: body }),
      });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.body.fields) setErrors(err.body.fields);
      setFormError(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-6 touch:[&_input:not([type=file])]:min-h-[48px]">
      <div className="w-full max-w-[440px]">
        <div className="mb-4 flex items-center justify-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-btn bg-brand text-sm font-semibold text-white"
          >
            D
          </span>
          <div className="text-sm font-semibold">DigitRell TMS</div>
        </div>
        <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-6">
          {done ? (
            <>
              <h1 className="text-xl font-[650]">Thank you, receipt confirmed</h1>
              <p className="mt-2 text-sm text-ink-muted">
                Shipment {info?.number} is marked delivered. Please sign the driver&apos;s LR copy with the same counts.
              </p>
            </>
          ) : loadError ? (
            <>
              <h1 className="text-xl font-[650]">This link doesn&apos;t work any more</h1>
              <p className="mt-2 text-sm text-ink-muted">{loadError}</p>
            </>
          ) : !info ? (
            <Skeleton />
          ) : (
            <>
              <h1 className="text-xl font-[650]">Confirm receipt of {info.number}</h1>
              <p className="mt-2 text-sm text-ink-muted">
                From {info.shipper}
                {info.carrier ? `, carried by ${info.carrier}` : ''}
                {info.truckNumber ? ` (truck ${info.truckNumber}${info.driverName ? `, ${info.driverName}` : ''})` : ''}
                {info.lrNumber ? `. LR ${info.lrNumber}` : ''}.
                {info.receiver ? ` Delivery to ${info.receiver.name}, ${info.receiver.city}.` : ''}
              </p>
              {info.materials.length > 0 && (
                <ul className="mt-3 rounded-card bg-subtle p-3 text-sm">
                  {info.materials.map((m, i) => (
                    <li key={i}>
                      {m.name}: {m.packageQty} {m.packageUnit.toLowerCase()}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-sm">
                Count the goods once unloaded. Enter what you actually received; you do not have to accept counts you
                did not receive.
              </p>
              {formError && (
                <Banner tone="danger" className="mt-3">
                  {formError}
                </Banner>
              )}
              <div className="mt-4 grid grid-cols-3 gap-3">
                <TextField
                  label="Good"
                  required
                  inputMode="numeric"
                  value={good}
                  error={errors.goodQty}
                  onChange={(e) => setGood(e.target.value)}
                />
                <TextField
                  label="Damaged"
                  required
                  inputMode="numeric"
                  value={damaged}
                  error={errors.damagedQty}
                  onChange={(e) => setDamaged(e.target.value)}
                />
                <TextField
                  label="Missing"
                  required
                  inputMode="numeric"
                  value={missing}
                  error={errors.shortQty}
                  onChange={(e) => setMissing(e.target.value)}
                />
              </div>
              {info.booked != null && (
                <p className="mt-1 text-xs text-ink-muted">
                  Booked: {info.booked}. Entered: {total}.
                </p>
              )}
              <div className="mt-3 flex flex-col gap-3">
                <TextField
                  label="Remarks"
                  optional
                  maxLength={300}
                  value={remarks}
                  error={errors.remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="e.g. 5 cartons wet, seal broken"
                />
                <PhotoPicker label="Photos" photos={photos} onChange={setPhotos} testId="consignee-photos" />
              </div>
              <Button className="mt-4 min-h-[48px] w-full !text-base" loading={busy} onClick={submit}>
                Confirm receipt
              </Button>
              <p className="mt-3 text-xs text-ink-muted">
                Not accepting the goods? Tell the driver; they record the refusal. Do not confirm here.
              </p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
