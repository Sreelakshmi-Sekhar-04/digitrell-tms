'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { ewbErrorText, useEwbCall } from '@/hooks/useEwbCall';
import { rupees } from '@/utils/format.utils';
import { ERR_BOX } from '@/constants/carrier.constants';
import { EWB_DOC_TYPES, EWB_UQC } from '@/constants/eway.constants';
import type { EwbInvoice, EwbMissing, EwbParty, EwbPreview } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';

type Mode = 'generate' | 'fetch' | 'manual';

const label = (list: readonly (readonly [string, string])[], code: string) => list.find(([c]) => c === code)?.[1] ?? code;

function Party({ title, p }: { title: string; p: EwbParty }) {
  return (
    <div className="min-w-0 rounded-xl border border-line-faint p-3 text-sm">
      <h4 className="text-xs font-bold uppercase tracking-wide text-ink-muted">{title}</h4>
      <p className="mt-1 break-words font-semibold">{p.name || '—'}</p>
      <p className="break-words text-ink-muted">{[p.addr1, p.place].filter(Boolean).join(', ') || '—'}</p>
      <p className="text-ink-muted">
        GSTIN {p.gstin || '—'} · pincode {p.pincode || '—'} · state code {p.stateCode || '—'}
      </p>
    </div>
  );
}

/**
 * Review before generating: everything that will be sent, what is missing and who must fill it. The carrier checks
 * and confirms. Two fallbacks sit beside it: fetch a bill that already exists, or record one by hand.
 */
export function EwayGenerateDrawer({
  loadId,
  invoice,
  hasTruck,
  startMode = 'generate',
  onClose,
  onDone,
}: {
  loadId: string;
  /** The invoice to generate for; null when no invoice is entered (only the manual entry is possible). */
  invoice: EwbInvoice | null;
  hasTruck: boolean;
  startMode?: Mode;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const base = `/carrier/loads/${loadId}/eway`;
  const [mode, setMode] = useState<Mode>(invoice ? startMode : 'manual');
  const [distance, setDistance] = useState('');
  const [withVehicle, setWithVehicle] = useState(hasTruck);
  const [preview, setPreview] = useState<EwbPreview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [number, setNumber] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [reason, setReason] = useState('');
  const [asked, setAsked] = useState(false);
  const [note, setNote] = useState('');
  const gen = useEwbCall();
  const ask = useEwbCall();
  const alt = useEwbCall();

  const loadPreview = useCallback(
    async (km: string, wv: boolean) => {
      if (!invoice) return;
      setLoading(true);
      setLoadError('');
      try {
        const q = new URLSearchParams({ withVehicle: String(wv) });
        if (km) q.set('distanceKm', km);
        const p = await api<EwbPreview>(`${base}/invoices/${invoice.id}/preview?${q}`);
        setPreview(p);
        setDistance((d) => d || (p.payload.distanceKm ? String(p.payload.distanceKm) : ''));
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'The details could not be loaded.');
      } finally {
        setLoading(false);
      }
    },
    [base, invoice],
  );

  useEffect(() => {
    if (mode === 'generate') loadPreview('', withVehicle);
    // The first load and a change of vehicle choice; distance reloads on blur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, withVehicle]);

  const km = distance.replace(/\D/g, '');
  const missing = preview?.missing ?? [];
  const shipperMissing = missing.filter((m) => m.owner === 'SHIPPER');
  const carrierMissing = missing.filter((m) => m.owner === 'CARRIER' && m.field !== 'distanceKm');
  const blocked = missing.length > 0 || preview?.totalMismatch != null;

  const finish = (msg: string, text?: string) => {
    toast({ tone: 'success', title: msg, text });
    onDone();
    onClose();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'generate') {
      if (!invoice || blocked) return;
      const r = await gen.run(`${base}/invoices/${invoice.id}/generate`, 'POST', {
        distanceKm: km ? Number(km) : undefined,
        withVehicle,
      });
      if (r) finish('E-way bill generated.', 'It will show on the LR.');
      else if (gen.error?.code === 'EWB_DATA_MISSING') loadPreview(km, withVehicle);
    } else if (mode === 'fetch') {
      const r = await alt.run(`${base}/fetch`, 'POST', { number, invoiceId: invoice!.id });
      if (r) finish('E-way bill fetched.', 'Its details were read from the e-way bill system.');
    } else {
      const r = await alt.run(`${base}/manual`, 'POST', { number, validUntil, invoiceId: invoice?.id ?? null, reason });
      if (r) finish('E-way bill recorded.', 'Cancel or extend it on the portal; it is only noted here.');
    }
  };

  const askShipper = async () => {
    if (!invoice) return;
    const r = await ask.run(`${base}/request-data`, 'POST', {
      invoiceId: invoice.id,
      fields: shipperMissing.map((m) => m.field),
      note: note || undefined,
    });
    if (r) {
      setAsked(true);
      toast({ tone: 'success', title: 'The shipper was asked to fill these in.' });
    }
  };

  const err = mode === 'generate' ? gen.error : alt.error;
  const p = preview?.payload;
  const submitting = gen.busy || alt.busy;
  const tabBtn = (m: Mode, text: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => setMode(m)}
      className={`min-h-[44px] rounded-lg px-3 text-sm font-semibold ${mode === m ? 'bg-brand-tint text-brand-dark' : 'text-ink-muted hover:bg-[#F1F5F4]'}`}
    >
      {text}
    </button>
  );

  return (
    <Drawer
      open
      wide
      title={invoice ? `E-way bill for invoice ${invoice.number}` : 'Record an e-way bill'}
      subtitle="Check the details taken from the booking, then confirm."
      onClose={onClose}
      onSubmit={submit}
      dirty={!!number || !!reason}
      footer={
        <Button
          type="submit"
          loading={submitting}
          disabled={submitting || (mode === 'generate' && (loading || blocked || !invoice))}
        >
          {mode === 'generate' ? 'Confirm and generate' : mode === 'fetch' ? 'Fetch e-way bill' : 'Save e-way bill'}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {invoice && (
          <div role="tablist" aria-label="How to add the e-way bill" className="flex flex-wrap gap-1">
            {tabBtn('generate', 'Generate')}
            {tabBtn('fetch', 'I already have one')}
            {tabBtn('manual', 'Enter manually')}
          </div>
        )}
        {err && (
          <p role="alert" className={ERR_BOX}>
            {ewbErrorText(err)}
          </p>
        )}

        {mode === 'fetch' && (
          <>
            <p className="text-sm text-ink-muted">
              Type the 12-digit number. DigitRell reads it from the e-way bill system and links it to this invoice.
            </p>
            <TextField
              label="E-way bill number"
              required
              inputMode="numeric"
              value={number}
              onChange={(e) => setNumber(e.target.value.replace(/\D/g, '').slice(0, 12))}
              error={err?.fields.number}
              help="12 digits"
            />
          </>
        )}

        {mode === 'manual' && (
          <>
            <p className="text-sm text-ink-muted">
              Use this only when the system cannot reach the e-way bill service. The number is kept as typed and cannot
              be cancelled or extended from here.
            </p>
            <TextField
              label="E-way bill number"
              required
              inputMode="numeric"
              value={number}
              onChange={(e) => setNumber(e.target.value.replace(/\D/g, '').slice(0, 12))}
              error={err?.fields.number}
              help="12 digits"
            />
            <TextField
              label="Valid till"
              required
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              error={err?.fields.validUntil}
            />
            <TextField
              label="Why is it entered by hand?"
              required
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={err?.fields.reason}
              placeholder="e.g. Made on the portal by the consignor"
            />
          </>
        )}

        {mode === 'generate' && (
          <>
            {preview?.mock && (
              <p role="status" className="rounded-xl bg-tone-action-bg px-3 py-2 text-sm font-semibold text-[#6B2E08]">
                Demo mode: this e-way bill is simulated and is not valid. Do not use it to move goods.
              </p>
            )}
            {loading && !preview && <p className="text-sm text-ink-muted">Loading the details…</p>}
            {loadError && (
              <p role="alert" className={ERR_BOX}>
                {loadError}
              </p>
            )}
            {p && (
              <>
                {missing.length > 0 && (
                  <section aria-label="Missing details" className="rounded-xl border border-[#E9C28A] bg-tone-action-bg p-4">
                    <h3 className="text-sm font-bold text-[#6B2E08]">Fill these in before generating</h3>
                    {shipperMissing.length > 0 && (
                      <MissingGroup title="The shipper must fill" items={shipperMissing}>
                        {asked ? (
                          <p role="status" className="text-sm font-semibold text-tone-success">
                            Asked. You will see the change here once the shipper fills it in; reload to check.
                          </p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            <TextField
                              label="Note to the shipper"
                              optional
                              maxLength={300}
                              value={note}
                              onChange={(e) => setNote(e.target.value)}
                            />
                            <div>
                              <Button type="button" variant="secondary" loading={ask.busy} onClick={askShipper}>
                                Ask shipper to fill
                              </Button>
                            </div>
                            {ask.error && (
                              <p role="alert" className="text-sm font-semibold text-[#7A1616]">
                                {ask.error.message}
                              </p>
                            )}
                          </div>
                        )}
                      </MissingGroup>
                    )}
                    {carrierMissing.length > 0 && (
                      <MissingGroup title="You must fill" items={carrierMissing}>
                        <div className="flex flex-wrap gap-3 text-sm">
                          {carrierMissing.some((m) => m.field === 'transporter.id') && (
                            <Link href="/carrier/fleet?tab=profile" className="font-semibold text-brand-dark underline">
                              Open company profile
                            </Link>
                          )}
                          {carrierMissing.some((m) => m.field === 'vehicleNo') && (
                            <>
                              <Link href="/carrier/fleet?tab=trucks" className="font-semibold text-brand-dark underline">
                                Open trucks
                              </Link>
                              <button
                                type="button"
                                className="min-h-[24px] font-semibold text-brand-dark underline"
                                onClick={() => setWithVehicle(false)}
                              >
                                Generate without the vehicle for now
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className="min-h-[24px] font-semibold text-brand-dark underline"
                            onClick={() => loadPreview(km, withVehicle)}
                          >
                            I fixed it: check again
                          </button>
                        </div>
                      </MissingGroup>
                    )}
                  </section>
                )}
                {preview?.totalMismatch != null && (
                  <p role="alert" className={ERR_BOX}>
                    {ewbErrorText({ code: 'EWB_TOTAL_MISMATCH', message: '', fields: {} })} The items add up to{' '}
                    {rupees(preview.totalMismatch)}; the invoice says {rupees(p.totals.invoiceValue)}.
                  </p>
                )}

                <section aria-label="Document" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Fact k="Document" v={`${label(EWB_DOC_TYPES, p.docType)} ${p.docNo}`} />
                  <Fact k="Date" v={p.docDate || 'Missing'} />
                  <Fact k="Invoice value" v={rupees(p.totals.invoiceValue)} />
                </section>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <Party title="From (consignor)" p={p.from} />
                  <Party title="To (consignee)" p={p.to} />
                </div>

                <section aria-label="Items">
                  <h3 className="mb-2 text-sm font-bold">Items</h3>
                  <ul className="flex flex-col gap-2">
                    {p.items.map((it, i) => (
                      <li key={i} className="rounded-xl border border-line-faint p-3 text-sm">
                        <p className="break-words font-semibold">{it.name}</p>
                        <p className="text-ink-muted">
                          HSN {it.hsn || 'missing'} · {it.quantity} {it.uqc ? label(EWB_UQC, it.uqc) : 'unit missing'} · taxable{' '}
                          {rupees(it.taxable)}
                        </p>
                        <p className="text-ink-muted">
                          CGST {it.cgstRate}% · SGST {it.sgstRate}% · IGST {it.igstRate}% · cess {it.cessRate}%
                        </p>
                      </li>
                    ))}
                  </ul>
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                    <Total k="Taxable" v={p.totals.taxable} />
                    <Total k="CGST" v={p.totals.cgst} />
                    <Total k="SGST" v={p.totals.sgst} />
                    <Total k="IGST" v={p.totals.igst} />
                    <Total k="Cess" v={p.totals.cess} />
                    <Total k="Other" v={p.totals.other} />
                  </dl>
                </section>

                <section aria-label="Transport" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <TextField
                    label="Distance (km)"
                    required
                    inputMode="numeric"
                    value={distance}
                    onChange={(e) => setDistance(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    onBlur={() => km && loadPreview(km, withVehicle)}
                    error={err?.fields.distanceKm}
                    help="From the lane. Change it if the portal's distance differs."
                  />
                  <div className="text-sm">
                    <p className="text-xs font-semibold text-ink-muted">Transporter</p>
                    <p className="break-words font-semibold">{p.transporterName}</p>
                    <p className="text-ink-muted">ID {p.transporterId || 'missing'}</p>
                  </div>
                  <div className="text-sm">
                    <p className="text-xs font-semibold text-ink-muted">Vehicle</p>
                    <p className="font-semibold">
                      {p.vehicleNo ?? 'Not added'} · {p.vehicleType === 'O' ? 'Over-dimensional' : 'Regular'}
                    </p>
                  </div>
                  <label className="flex min-h-[44px] cursor-pointer items-start gap-2.5 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4"
                      checked={withVehicle}
                      disabled={!hasTruck}
                      onChange={(e) => setWithVehicle(e.target.checked)}
                    />
                    <span>
                      Add the assigned truck now
                      <span className="block text-xs text-ink-muted">
                        {hasTruck
                          ? 'Validity starts when a vehicle is added.'
                          : 'No truck is assigned yet. You can add it later with Update vehicle.'}
                      </span>
                    </span>
                  </label>
                </section>
              </>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0 text-sm">
      <p className="text-xs font-semibold text-ink-muted">{k}</p>
      <p className="break-words font-semibold">{v}</p>
    </div>
  );
}

function Total({ k, v }: { k: string; v: number }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-ink-muted">{k}</dt>
      <dd className="tabular font-semibold">{rupees(v)}</dd>
    </div>
  );
}

function MissingGroup({ title, items, children }: { title: string; items: EwbMissing[]; children: React.ReactNode }) {
  return (
    <div className="mt-3">
      <p className="text-sm font-semibold">{title}</p>
      <ul className="my-1.5 list-disc pl-5 text-sm">
        {items.map((m) => (
          <li key={m.field}>{m.label}</li>
        ))}
      </ul>
      {children}
    </div>
  );
}
