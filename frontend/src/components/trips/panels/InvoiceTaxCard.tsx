import { useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { InvoiceTaxDrawer } from '@/components/trips/panels/InvoiceTaxDrawer';
import type { GoodsInvoiceView, GoodsInvoicesRes, TripDetail } from '@/types/trip.types';

const stateOf = (gstin: string | null) => (gstin && /^\d{2}/.test(gstin) ? gstin.slice(0, 2) : null);

/** What an invoice still lacks for an e-way bill, in words (value, HSN, unit, quantity, taxable value, rate). */
function missing(i: GoodsInvoiceView) {
  const gaps: string[] = [];
  if (i.value == null) gaps.push('invoice value');
  if (i.materials.some((m) => !m.hsnCode)) gaps.push('HSN code');
  if (i.materials.some((m) => !m.uqc || m.quantity == null)) gaps.push('unit and quantity');
  if (i.materials.some((m) => m.taxableValue == null)) gaps.push('taxable value');
  if (i.materials.some((m) => m.cgstRate == null && m.igstRate == null)) gaps.push('GST rate');
  return gaps;
}

/**
 * "Invoice and tax details": what the carrier's e-way bill is built from. After award the shipper can still
 * fill in or correct it here (the cargo itself is fixed). Locked while an e-way bill is active or being made.
 */
export function InvoiceTaxCard({ trip }: { trip: TripDetail }) {
  const res = useApi<GoodsInvoicesRes>(`/trips/${trip.id}/goods-invoices`);
  const [editing, setEditing] = useState<GoodsInvoiceView | null>(null);
  const data = res.data;
  if (!data || data.invoices.length === 0) return null;
  const awarded = !!trip.carrier;
  const from = stateOf(data.pickupGstin);
  const to = stateOf(data.dropGstin);
  return (
    <Card className="p-4" data-testid="invoice-tax-card">
      <h2 className="mb-3 text-lg font-semibold">Invoice and tax details</h2>
      <div className="flex flex-col gap-3 text-sm">
        {data.invoices.map((i) => {
          const gaps = missing(i);
          return (
            <div key={i.id} className="rounded-card border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="break-all font-semibold">Invoice {i.number}</span>
                {i.locked ? (
                  <Chip tone="success">E-way bill made</Chip>
                ) : gaps.length ? (
                  <Chip tone="action">Details missing</Chip>
                ) : (
                  <Chip tone="neutral">Ready</Chip>
                )}
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                {i.value != null ? `Value ${rupees(i.value)}` : 'Value not entered'}
                {i.materials.length ? ` · ${i.materials.length} line${i.materials.length > 1 ? 's' : ''}` : ''}
              </p>
              {gaps.length > 0 && !i.locked && (
                <p className="mt-1 text-xs text-tone-action-ink">Still needed: {gaps.join(', ')}.</p>
              )}
              {awarded && data.editable && (
                <div className="mt-2.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={i.locked}
                    onClick={() => setEditing(i)}
                    aria-label={`Edit invoice ${i.number}`}
                  >
                    Edit details
                  </Button>
                  {i.locked && (
                    <p className="mt-1.5 text-xs text-ink-muted">
                      An e-way bill is active for this invoice. Ask the carrier to cancel it before changing the data.
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {editing && (
        <InvoiceTaxDrawer
          tripId={trip.id}
          invoice={editing}
          intrastate={from && to ? from === to : null}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            res.reload();
          }}
        />
      )}
    </Card>
  );
}
