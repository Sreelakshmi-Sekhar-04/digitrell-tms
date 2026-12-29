'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { hasRole } from '@/utils/carrier.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { rupees } from '@/utils/format.utils';
import { openCarrierConsolidatedEwb, openCarrierEwb } from '@/utils/document.utils';
import { EWB_SOURCE_LABEL } from '@/constants/eway.constants';
import { EWB_STATUS_TONE, EWB_STATUS_LABEL } from '@/constants/carrier.constants';
import type { EwbBill, EwbInvoice, EwbList, EwbRequirement } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import {
  CancelEwbDialog,
  ConsolidateDialog,
  ExtendEwbDialog,
  UpdateVehicleDialog,
} from '@/components/carrier/eway/EwayDialogs';
import { EwayGenerateDrawer } from '@/components/carrier/eway/EwayGenerateDrawer';

const HOUR = 3600_000;

/** Hours to expiry: negative once expired; null when no validity yet. */
const hoursLeft = (b: EwbBill) => (b.validUntil ? (new Date(b.validUntil).getTime() - Date.now()) / HOUR : null);

type Dialog =
  | { kind: 'generate'; invoice: EwbInvoice | null; mode?: 'generate' | 'fetch' | 'manual' }
  | { kind: 'vehicle'; bills: EwbBill[] }
  | { kind: 'cancel'; bill: EwbBill }
  | { kind: 'extend'; bill: EwbBill }
  | { kind: 'consolidate' };

function Requirement({ r }: { r: EwbRequirement }) {
  if (r.required === true) return <Chip tone="action">Required</Chip>;
  if (r.required === false) return <Chip tone="neutral">Not required</Chip>;
  return <Chip tone="neutral">Unknown</Chip>;
}

/**
 * The e-way bills of a load, per invoice: whether one is required, the bill with its validity and vehicle, and the
 * actions the carrier can take. Accounts users see it but cannot change anything.
 */
export function EwayBillsCard({
  loadId,
  ewb,
  loading,
  error,
  truckNumber,
  onChanged,
}: {
  loadId: string;
  ewb: EwbList | null;
  loading: boolean;
  error: string | null;
  truckNumber: string | null;
  /** Called after any change so the load and the list are read again. */
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const can = hasRole(user, 'OWNER', 'TRAFFIC_MANAGER');
  const [dlg, setDlg] = useState<Dialog | null>(null);

  if (loading && !ewb)
    return (
      <Card id="ewb-card" className="p-4">
        <Skeleton lines={3} />
      </Card>
    );
  if (error || !ewb)
    return (
      <Card id="ewb-card" className="p-4">
        <h2 className="text-base font-semibold">E-way bills</h2>
        <p className="mt-1 text-sm text-ink-muted">{error ?? 'E-way bills could not be loaded.'}</p>
      </Card>
    );

  const { actions } = ewb;
  const byVehicle = new Map<string, number>();
  ewb.ewayBills.filter((b) => b.status === 'ACTIVE' && b.vehicleNo).forEach((b) => byVehicle.set(b.vehicleNo!, (byVehicle.get(b.vehicleNo!) ?? 0) + 1));
  const canConsolidate = can && [...byVehicle.values()].some((n) => n >= 2);
  const mismatched = ewb.ewayBills.filter((b) => actions.vehicleMismatch.includes(b.id));
  const known = new Set(ewb.invoices.map((i) => i.id));
  const loose = ewb.ewayBills.filter((b) => !b.invoiceId || !known.has(b.invoiceId));

  const Bill = ({ b }: { b: EwbBill }) => {
    const left = hoursLeft(b);
    const warn = b.status === 'ACTIVE' && left != null && left <= 8;
    const expired = b.status === 'ACTIVE' && (b.expiredNow || (left != null && left <= 0));
    // Past its validity the portal status can still read ACTIVE: show it as expired, never as a green "Active".
    const tone = expired ? 'danger' : (EWB_STATUS_TONE[b.status] ?? 'neutral');
    return (
      <li data-testid="ewb-row" className="flex flex-col gap-1.5 border-t border-line-faint py-3 text-sm first:border-t-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="break-all font-semibold">{b.number ?? 'Being generated…'}</span>
          <span className="flex flex-wrap gap-1.5">
            {b.isMock && <Chip tone="danger">Mock – not valid</Chip>}
            {warn && !expired && <Chip tone="danger">{`Expires in ${Math.max(1, Math.ceil(left!))}h`}</Chip>}
            <Chip tone={tone}>{expired ? 'Expired' : (EWB_STATUS_LABEL[b.status] ?? b.status)}</Chip>
          </span>
        </div>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-0.5 text-sm text-ink-muted sm:grid-cols-2">
          <div>Generated: {b.generatedAt ? dateTimeIST(b.generatedAt) : '—'}</div>
          <div>Valid till: {b.validUntil ? dateTimeIST(b.validUntil) : 'Starts when a vehicle is added'}</div>
          <div>Vehicle: {b.vehicleNo ?? 'Not added'}</div>
          <div>Source: {EWB_SOURCE_LABEL[b.source] ?? b.source}</div>
        </dl>
        {b.status === 'CANCELLED' && b.cancelRemark && <p className="text-sm text-ink-muted">Cancelled: {b.cancelRemark}</p>}
        {b.number && b.status !== 'PENDING' && (
          <div className="mt-1 flex flex-wrap gap-2">
            {b.status === 'ACTIVE' && can && b.canExtend && (
              <Button size="sm" variant={warn ? 'primary' : 'secondary'} onClick={() => setDlg({ kind: 'extend', bill: b })}>
                {warn ? 'Extend now' : 'Extend'}
              </Button>
            )}
            {b.status === 'ACTIVE' && can && actions.canUpdateVehicle && (
              <Button size="sm" variant="secondary" onClick={() => setDlg({ kind: 'vehicle', bills: [b] })}>
                Update vehicle
              </Button>
            )}
            {b.status === 'ACTIVE' && can && (b.canCancel || b.source === 'MANUAL') && (
              <Button size="sm" variant="ghost" onClick={() => setDlg({ kind: 'cancel', bill: b })}>
                {b.source === 'MANUAL' ? 'Mark void' : 'Cancel'}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => openCarrierEwb(loadId, b.id)}>
              View / print
            </Button>
          </div>
        )}
        {b.status === 'ACTIVE' && can && !b.canCancel && b.source !== 'MANUAL' && (
          <p className="text-xs text-ink-muted">Too late to cancel: it will expire on its own.</p>
        )}
        {b.status === 'ACTIVE' && b.source === 'MANUAL' && (
          <p className="text-xs text-ink-muted">Entered by hand: cancel or extend it on the portal yourself.</p>
        )}
      </li>
    );
  };

  return (
    <Card id="ewb-card" className="p-4" aria-labelledby="ewb-title">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ewb-title" className="text-base font-semibold">
            E-way bills
          </h2>
          <p className="text-sm text-ink-muted">
            One per invoice above ₹50,000 (some states allow more inside the state). The LR shows the active ones.
          </p>
        </div>
        {canConsolidate && (
          <Button size="sm" variant="secondary" onClick={() => setDlg({ kind: 'consolidate' })}>
            Consolidate
          </Button>
        )}
      </div>

      {mismatched.length > 0 && can && (
        <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-card bg-tone-action-bg px-3 py-2.5 text-sm font-semibold text-tone-action-ink">
          <span>
            {mismatched.length} e-way bill{mismatched.length > 1 ? 's are' : ' is'} not on {actions.truckNumber ?? 'the assigned truck'}.
          </span>
          <Button size="sm" onClick={() => setDlg({ kind: 'vehicle', bills: mismatched })}>
            Update the vehicle on {mismatched.length} e-way bill{mismatched.length > 1 ? 's' : ''}
          </Button>
        </div>
      )}
      {actions.override && (
        <p className="mb-3 rounded-card bg-tone-neutral-bg px-3 py-2 text-sm">
          The owner issued the LR without a required e-way bill: {actions.override.reason}
        </p>
      )}

      {ewb.requirement.perInvoice.map((r) => {
        const inv = ewb.invoices.find((i) => i.id === r.invoiceId) ?? null;
        const bills = ewb.ewayBills.filter((b) => b.invoiceId === r.invoiceId && r.invoiceId);
        const blocking = bills.some((b) => b.status === 'ACTIVE' || b.status === 'PENDING');
        return (
          <section key={r.invoiceId ?? 'none'} aria-label={inv ? `Invoice ${inv.number}` : 'No invoice'} className="mb-4 rounded-card border border-line-faint p-3.5 last:mb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {inv ? `Invoice ${inv.number}` : 'No invoice entered'}
                {inv?.value != null && <span className="font-normal text-ink-muted"> · {rupees(inv.value)}</span>}
              </h3>
              <Requirement r={r} />
            </div>
            <p className="mt-1 text-sm text-ink-muted">
              {r.reason} {r.required != null && r.limit ? `Limit ${rupees(r.limit)}.` : ''}
            </p>
            {bills.length > 0 && <ul className="mt-2">{bills.map((b) => <Bill key={b.id} b={b} />)}</ul>}
            {can && !blocking && actions.canGenerate && (
              <div className="mt-2 flex flex-wrap gap-2">
                {inv && (
                  <Button size="sm" onClick={() => setDlg({ kind: 'generate', invoice: inv })}>
                    Generate e-way bill
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDlg({ kind: 'generate', invoice: inv, mode: inv ? 'fetch' : 'manual' })}
                >
                  {inv ? 'I already have an e-way bill' : 'Enter an e-way bill manually'}
                </Button>
              </div>
            )}
          </section>
        );
      })}

      {loose.length > 0 && (
        <section aria-label="Other e-way bills" className="mt-4 rounded-card border border-line-faint p-3.5">
          <h3 className="text-sm font-semibold">Other e-way bills</h3>
          <ul className="mt-1">{loose.map((b) => <Bill key={b.id} b={b} />)}</ul>
        </section>
      )}

      {ewb.consolidated.length > 0 && (
        <section aria-label="Consolidated e-way bills" className="mt-4 rounded-card border border-line-faint p-3.5">
          <h3 className="text-sm font-semibold">Consolidated e-way bills</h3>
          <ul className="mt-1">
            {ewb.consolidated.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line-faint py-2 text-sm first:border-t-0">
                <span className="min-w-0 break-all">
                  <span className="font-semibold">{c.number}</span> · {c.vehicleNo} · {c.ewayBills.length} bills
                  {c.status !== 'ACTIVE' ? ' · replaced' : ''}
                </span>
                <Button size="sm" variant="ghost" onClick={() => openCarrierConsolidatedEwb(loadId, c.id)}>
                  View / print
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!can && <p className="mt-3 text-xs text-ink-muted">Only the owner or traffic manager can change e-way bills.</p>}

      {dlg?.kind === 'generate' && (
        <EwayGenerateDrawer
          loadId={loadId}
          invoice={dlg.invoice}
          hasTruck={!!truckNumber}
          startMode={dlg.mode}
          onClose={() => setDlg(null)}
          onDone={onChanged}
        />
      )}
      {dlg?.kind === 'vehicle' && (
        <UpdateVehicleDialog
          loadId={loadId}
          bills={dlg.bills}
          truckNumber={truckNumber}
          onClose={() => setDlg(null)}
          onDone={onChanged}
        />
      )}
      {dlg?.kind === 'cancel' && <CancelEwbDialog loadId={loadId} bill={dlg.bill} onClose={() => setDlg(null)} onDone={onChanged} />}
      {dlg?.kind === 'extend' && <ExtendEwbDialog loadId={loadId} bill={dlg.bill} onClose={() => setDlg(null)} onDone={onChanged} />}
      {dlg?.kind === 'consolidate' && (
        <ConsolidateDialog
          loadId={loadId}
          bills={ewb.ewayBills.filter((b) => b.status === 'ACTIVE' && b.vehicleNo && !b.consolidatedId)}
          onClose={() => setDlg(null)}
          onDone={onChanged}
        />
      )}
    </Card>
  );
}
