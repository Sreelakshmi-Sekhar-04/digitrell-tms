'use client';

import { dateTimeIST } from '@/utils/date.utils';
import type { EwbList } from '@/types/carrier.types';
import { TextField } from '@/components/ui/Field';

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s/g, '').toUpperCase();

/** Invoice numbers that need an e-way bill on the assigned truck and do not have one yet. */
export function ewbBlocking(ewb: EwbList | null, truckNumber: string | null): string[] {
  if (!ewb) return [];
  const truck = norm(truckNumber);
  return ewb.requirement.perInvoice
    .filter(
      (r) =>
        r.required === true &&
        !ewb.ewayBills.some((e) => e.invoiceId === r.invoiceId && e.status === 'ACTIVE' && norm(e.vehicleNo) === truck),
    )
    .map((r) => r.invoiceNumber ?? 'without a number');
}

export interface EwbOverrideState {
  on: boolean;
  reason: string;
}
export const noOverride: EwbOverrideState = { on: false, reason: '' };

/** The ewbOverride part of the LR request body: only when the owner chose it and gave a reason. */
export const ewbOverrideBody = (o: EwbOverrideState) => (o.on ? { ewbOverride: { reason: o.reason } } : {});

/**
 * E-way bills on the LR issue panel: read-only (they are made in the E-way bills card, not typed here). When a
 * required one is missing the panel says which invoices, links to the card, and lets only the owner issue anyway.
 */
export function LrEwayBlock({
  ewb,
  truckNumber,
  isOwner,
  errors,
  override,
  onOverride,
  disabled,
}: {
  ewb: EwbList | null;
  truckNumber: string | null;
  isOwner: boolean;
  /** Field errors from the last LR call (EWB_REQUIRED comes as `invoice.<number>` keys). */
  errors: Record<string, string>;
  override: EwbOverrideState;
  onOverride: (o: EwbOverrideState) => void;
  disabled?: boolean;
}) {
  const active = (ewb?.ewayBills ?? []).filter((e) => e.status === 'ACTIVE' && e.number);
  const blocking = ewbBlocking(ewb, truckNumber);
  const serverBlock = Object.entries(errors).filter(([k]) => k.startsWith('invoice.'));
  const needs = blocking.length > 0 || serverBlock.length > 0;
  return (
    <section aria-label="E-way bills for the LR" className="rounded-card border border-line-faint p-3.5">
      <h3 className="text-sm font-semibold">E-way bills on this LR</h3>
      {active.length > 0 ? (
        <ul data-testid="lr-ewb-list" className="mt-1.5 flex flex-col gap-1 text-sm">
          {active.map((e) => (
            <li key={e.id} className="break-words">
              <span className="font-semibold">{e.number}</span>
              {e.invoiceNumber ? ` · invoice ${e.invoiceNumber}` : ''} · {e.vehicleNo ?? 'no vehicle'} ·{' '}
              {e.validUntil ? `valid till ${dateTimeIST(e.validUntil)}` : 'validity starts with a vehicle'}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-sm text-ink-muted">No active e-way bill yet. The LR will say &quot;to follow&quot;.</p>
      )}
      {needs && (
        <div role="alert" className="mt-2 rounded-btn bg-tone-action-bg px-3 py-2 text-sm text-tone-action-ink">
          <p className="font-semibold">
            An e-way bill on {truckNumber ?? 'the assigned truck'} is needed for invoice
            {(serverBlock.length || blocking.length) > 1 ? 's' : ''}{' '}
            {blocking.length ? blocking.join(', ') : serverBlock.map(([k]) => k.replace('invoice.', '')).join(', ')}.
          </p>
          <a href="#ewb-card" className="mt-1 inline-flex min-h-[44px] items-center font-semibold text-brand-dark underline">
            Go to E-way bills
          </a>
        </div>
      )}
      {needs && isOwner && (
        <div className="mt-2">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-semibold">
            <input
              type="checkbox"
              className="h-4 w-4"
              disabled={disabled}
              checked={override.on}
              onChange={(e) => onOverride({ ...override, on: e.target.checked })}
            />
            Issue without e-way bill (owner only)
          </label>
          {override.on && (
            <TextField
              label="Reason for issuing without it"
              required
              maxLength={200}
              value={override.reason}
              onChange={(e) => onOverride({ ...override, reason: e.target.value })}
              error={errors.ewbOverride ?? errors['ewbOverride.reason']}
            />
          )}
        </div>
      )}
    </section>
  );
}
