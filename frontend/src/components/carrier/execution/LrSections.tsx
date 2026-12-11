'use client';

import type { ReactNode } from 'react';
import {
  COPY_OPTIONS,
  EMPTY_LR_ITEM,
  FREIGHT_TYPE_OPTIONS,
  GST_PAYER_OPTIONS,
  PACKAGE_TYPE_OPTIONS,
  PAYMENT_STATUS_OPTIONS,
  RISK_OPTIONS,
} from '@/constants/carrier.lr';
import type { LrPrefill } from '@/types/carrier.types';
import type { LrForm } from '@/utils/carrier.lr';
import { rupees } from '@/utils/format.utils';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';

export type SectionProps = {
  f: LrForm;
  set: <K extends keyof LrForm>(k: K, v: LrForm[K]) => void;
  pre: LrPrefill;
  errors: Record<string, string>;
  locked: boolean;
};

/** A read-only prefilled value from the masters. */
export function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="text-sm">
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="mt-0.5 break-words font-medium">{value || '—'}</div>
    </div>
  );
}

const grid = 'grid grid-cols-1 gap-3 sm:grid-cols-2';

export function HeaderSection({ f, set, pre, errors, locked }: SectionProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className={grid}>
        <Fact label="Carrier" value={pre.carrier.name} />
        <Fact label="Carrier GSTIN / PAN" value={`${pre.carrier.gstin ?? '—'} / ${pre.carrier.pan ?? '—'}`} />
        <Fact label="Shipment" value={pre.refs.shipmentNo} />
        <Fact label="Booking reference" value={pre.refs.bookingRef} />
      </div>
      <div className={grid}>
        <TextField
          label="Booking branch"
          optional
          disabled={locked}
          value={f.bookingBranch}
          onChange={(e) => set('bookingBranch', e.target.value)}
          error={errors.bookingBranch}
        />
        <TextField
          label="Delivery branch"
          optional
          disabled={locked}
          value={f.deliveryBranch}
          onChange={(e) => set('deliveryBranch', e.target.value)}
          error={errors.deliveryBranch}
        />
      </div>
      <fieldset disabled={locked}>
        <legend className="mb-1 text-[13px] font-semibold text-ink-soft">Copies to print</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {COPY_OPTIONS.map((o) => (
            <label key={o.value} className="flex min-h-[32px] items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand"
                checked={f.copyLabels.includes(o.value)}
                onChange={(e) =>
                  set(
                    'copyLabels',
                    e.target.checked ? [...f.copyLabels, o.value] : f.copyLabels.filter((x) => x !== o.value),
                  )
                }
              />
              {o.label}
            </label>
          ))}
        </div>
        {errors.copyLabels && <p className="mt-1 text-xs font-semibold text-tone-danger">{errors.copyLabels}</p>}
      </fieldset>
    </div>
  );
}

export function PartiesSection({ pre }: Pick<SectionProps, 'pre'>) {
  const a = pre.consignor;
  const b = pre.consignee;
  return (
    <div className={grid}>
      <div className="flex flex-col gap-2 rounded-xl bg-brand-soft p-3">
        <div className="text-xs font-bold uppercase text-ink-muted">Consignor (shipper)</div>
        <Fact label="Name" value={a.name} />
        <Fact label="GSTIN / PAN" value={`${a.gstin ?? '—'} / ${a.pan ?? '—'}`} />
        <Fact label="Address" value={a.address} />
        <Fact label="Pickup at" value={a.pickupAddress} />
        <Fact label="Contact" value={a.contact} />
      </div>
      <div className="flex flex-col gap-2 rounded-xl bg-brand-soft p-3">
        <div className="text-xs font-bold uppercase text-ink-muted">Consignee</div>
        <Fact label="Name" value={b.name} />
        <Fact label="Legal name" value={b.legalName} />
        <Fact label="GSTIN / PAN" value={`${b.gstin} / ${b.pan ?? '—'}`} />
        <Fact label="Registered address" value={b.registeredAddress} />
        <Fact label="Delivery at" value={b.deliveryAddress} />
        <Fact label="Contact" value={b.contact} />
      </div>
      <p className="text-xs text-ink-muted sm:col-span-2">
        These come from the shipper&apos;s and consignee&apos;s records and are frozen on the LR when it is issued.
      </p>
    </div>
  );
}

export function RouteSection({ f, set, pre, errors, locked }: SectionProps) {
  return (
    <div className={grid}>
      <Fact label="From" value={pre.route.from} />
      <Fact label="To" value={pre.route.to} />
      <TextField
        label="Distance (km)"
        optional
        inputMode="numeric"
        disabled={locked}
        value={f.distanceKm}
        onChange={(e) => set('distanceKm', e.target.value.replace(/\D/g, ''))}
        error={errors.distanceKm}
      />
      <TextField
        label="Delivery branch"
        optional
        disabled={locked}
        value={f.deliveryBranch}
        onChange={(e) => set('deliveryBranch', e.target.value)}
      />
    </div>
  );
}

export function TruckSection({ f, set, pre, errors, locked }: SectionProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className={grid}>
        <Fact label="Vehicle" value={`${pre.vehicle.number} ${pre.vehicle.truckType} ${pre.vehicle.bodyType}`.trim()} />
        <Fact label="Driver" value={`${pre.driver.name} ${pre.driver.phone}`.trim()} />
        <Fact label="Driver licence" value={pre.driver.licenceNumber} />
      </div>
      <div className={grid}>
        <TextField
          label="E-way bill number"
          optional
          inputMode="numeric"
          disabled={locked}
          value={f.ewayBill}
          onChange={(e) => set('ewayBill', e.target.value.replace(/\D/g, '').slice(0, 12))}
          error={errors.ewayBill}
          help="12 digits."
        />
        <TextField
          label="E-way bill valid until"
          optional
          type="date"
          disabled={locked}
          value={f.ewayValidUntil}
          onChange={(e) => set('ewayValidUntil', e.target.value)}
          error={errors.ewayValidUntil}
        />
      </div>
    </div>
  );
}

export function GoodsSection({ f, set, errors, locked }: SectionProps) {
  const setItem = (n: number, k: keyof LrForm['items'][number], v: string) =>
    set(
      'items',
      f.items.map((it, i) => (i === n ? { ...it, [k]: v } : it)),
    );
  return (
    <div className="flex flex-col gap-3">
      {errors.items && <p className="text-xs font-semibold text-tone-danger">{errors.items}</p>}
      {f.items.map((it, n) => {
        const e = (k: string) => errors[`items.${n}.${k}`];
        return (
          <div key={n} className="rounded-xl border border-line-faint p-3" data-testid={`lr-item-${n + 1}`}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-ink-muted">Line {n + 1}</span>
              {!locked && f.items.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    set(
                      'items',
                      f.items.filter((_, i) => i !== n),
                    )
                  }
                >
                  Remove
                </Button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <TextField
                label="Packages"
                required
                inputMode="numeric"
                disabled={locked}
                value={it.packages}
                onChange={(ev) => setItem(n, 'packages', ev.target.value.replace(/\D/g, ''))}
                error={e('packages')}
              />
              <SelectField
                label="Package type"
                disabled={locked}
                value={it.packageType}
                onChange={(ev) => setItem(n, 'packageType', ev.target.value)}
                error={e('packageType')}
              >
                {PACKAGE_TYPE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </SelectField>
              <TextField
                label="Packing"
                optional
                disabled={locked}
                value={it.packingType}
                onChange={(ev) => setItem(n, 'packingType', ev.target.value)}
                error={e('packingType')}
              />
              <TextField
                label="Description"
                required
                disabled={locked}
                value={it.description}
                onChange={(ev) => setItem(n, 'description', ev.target.value)}
                error={e('description')}
              />
              <TextField
                label="Actual weight (kg)"
                required
                inputMode="decimal"
                disabled={locked}
                value={it.actualWeight}
                onChange={(ev) => setItem(n, 'actualWeight', ev.target.value)}
                error={e('actualWeight')}
              />
              <TextField
                label="Charged weight (kg)"
                optional
                inputMode="decimal"
                disabled={locked}
                value={it.chargedWeight}
                onChange={(ev) => setItem(n, 'chargedWeight', ev.target.value)}
                error={e('chargedWeight')}
              />
              <TextField
                label="Invoice no."
                optional
                disabled={locked}
                value={it.invoiceNo}
                onChange={(ev) => setItem(n, 'invoiceNo', ev.target.value)}
                error={e('invoiceNo')}
              />
              <TextField
                label="Invoice value (Rs.)"
                optional
                inputMode="decimal"
                disabled={locked}
                value={it.invoiceValue}
                onChange={(ev) => setItem(n, 'invoiceValue', ev.target.value)}
                error={e('invoiceValue')}
              />
            </div>
          </div>
        );
      })}
      {!locked && f.items.length < 30 && (
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={() => set('items', [...f.items, { ...EMPTY_LR_ITEM }])}>
            Add goods line
          </Button>
        </div>
      )}
    </div>
  );
}

export function FreightSection({ f, set, pre, errors, locked }: SectionProps) {
  const differs =
    f.freightAmount !== '' && pre.freight.agreed != null && Number(f.freightAmount) !== pre.freight.agreed;
  return (
    <div className="flex flex-col gap-3">
      <div className={grid}>
        <Fact label="Agreed freight (awarded)" value={pre.freight.agreed != null ? rupees(pre.freight.agreed) : '—'} />
        <TextField
          label="LR freight (Rs.)"
          inputMode="decimal"
          disabled={locked}
          value={f.freightAmount}
          onChange={(e) => set('freightAmount', e.target.value)}
          error={errors.freightAmount}
          help="Starts at the agreed amount. A different figure needs a remark."
        />
        <SelectField
          label="Freight payment"
          required
          disabled={locked}
          value={f.freightType}
          onChange={(e) => set('freightType', e.target.value)}
          error={errors.freightType}
        >
          {FREIGHT_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Payment status"
          disabled={locked}
          value={f.paymentStatus}
          onChange={(e) => set('paymentStatus', e.target.value)}
        >
          {PAYMENT_STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="GST payable by"
          optional
          disabled={locked}
          value={f.gstPayer}
          onChange={(e) => set('gstPayer', e.target.value)}
          error={errors.gstPayer}
        >
          <option value="">Not stated</option>
          {GST_PAYER_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="GST rate (%)"
          optional
          inputMode="decimal"
          disabled={locked}
          value={f.gstRatePct}
          onChange={(e) => set('gstRatePct', e.target.value)}
          error={errors.gstRatePct}
        />
        <TextField
          label="GST amount (Rs.)"
          optional
          inputMode="decimal"
          disabled={locked}
          value={f.gstAmount}
          onChange={(e) => set('gstAmount', e.target.value)}
          error={errors.gstAmount}
        />
      </div>
      <TextField
        label="Freight remarks"
        required={differs}
        optional={!differs}
        disabled={locked}
        value={f.freightRemarks}
        onChange={(e) => set('freightRemarks', e.target.value)}
        error={errors.freightRemarks}
      />
    </div>
  );
}

export function TermsSection({ f, set, errors, locked }: SectionProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className={grid}>
        <SelectField
          label="Risk"
          optional
          disabled={locked}
          value={f.riskType}
          onChange={(e) => set('riskType', e.target.value)}
        >
          <option value="">Not stated</option>
          {RISK_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <TextField label="Insurer" optional disabled={locked} value={f.insurer} onChange={(e) => set('insurer', e.target.value)} />
        <TextField
          label="Policy number"
          optional
          disabled={locked}
          value={f.policyNo}
          onChange={(e) => set('policyNo', e.target.value)}
        />
        <TextField
          label="Insured value (Rs.)"
          optional
          inputMode="decimal"
          disabled={locked}
          value={f.insuredValue}
          onChange={(e) => set('insuredValue', e.target.value)}
          error={errors.insuredValue}
        />
      </div>
      <TextField
        label="Special handling"
        optional
        disabled={locked}
        value={f.specialHandling}
        onChange={(e) => set('specialHandling', e.target.value)}
      />
      <TextField label="Remarks" optional disabled={locked} value={f.remarks} onChange={(e) => set('remarks', e.target.value)} />
      <div>
        <label htmlFor="lr-terms" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
          Conditions of carriage <span className="font-normal text-ink-muted">(from Company profile › LR series)</span>
        </label>
        <textarea
          id="lr-terms"
          rows={5}
          disabled={locked}
          value={f.terms}
          onChange={(e) => set('terms', e.target.value)}
          className="w-full rounded-btn border bg-white p-3 text-sm disabled:bg-[#F1F4F3]"
        />
        {errors.terms && <p className="mt-1 text-xs font-semibold text-tone-danger">{errors.terms}</p>}
      </div>
    </div>
  );
}

export function SignaturesSection({ f, set, errors, locked }: SectionProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className={grid}>
        <TextField
          label="Consignor acknowledged by"
          optional
          disabled={locked}
          value={f.consignorAckName}
          onChange={(e) => set('consignorAckName', e.target.value)}
        />
        <TextField
          label="Acknowledged at"
          optional
          type="datetime-local"
          disabled={locked}
          value={f.consignorAckAt}
          onChange={(e) => set('consignorAckAt', e.target.value)}
          error={errors.consignorAckAt}
        />
        <TextField
          label="Carrier representative"
          optional
          disabled={locked}
          value={f.carrierRepName}
          onChange={(e) => set('carrierRepName', e.target.value)}
        />
      </div>
      <p className="text-xs text-ink-muted">
        The receiver&apos;s name, quantity, damage and shortage are filled from the consignee&apos;s receipt when the goods
        are delivered. The signed copy comes back as the POD.
      </p>
    </div>
  );
}
