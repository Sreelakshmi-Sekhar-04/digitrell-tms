import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useTripAction } from '@/hooks/useTripAction';
import { rupees } from '@/utils/format.utils';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { ChoiceChips } from '@/components/ui/Choice';
import type { TripPanelProps } from '@/types/trip.types';

/** Invoice: lines with the billing agent's checks; approve, query, pay. */
export function InvoicePanel({ trip, onChanged }: TripPanelProps) {
  const { user } = useAuth();
  const { busy, run } = useTripAction(onChanged);
  const inv = trip.invoice!;
  const [querying, setQuerying] = useState(false);
  const [reason, setReason] = useState('');
  const [pay, setPay] = useState({ mode: 'UPI', reference: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const limit = user?.approvalLimit ?? null;
  const blocked =
    limit == null
      ? "Your role can't approve or record payments."
      : inv.total > limit
        ? `${rupees(inv.total)} is above your approval limit of ${rupees(limit)}.`
        : '';
  const needsHard = trip.pod.rule !== 'DIGITAL' && !trip.pod.hardCopy;
  const failed = inv.checks.filter((c) => !c.ok);

  const statusChip = {
    RECEIVED: <Chip tone="action">Waiting for approval</Chip>,
    APPROVED: <Chip tone="billing">Approved · due {dateShort(inv.dueDate)}</Chip>,
    PAID: <Chip tone="success">Paid</Chip>,
    QUERIED: <Chip tone="danger">Queried</Chip>,
  }[inv.status];

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            Invoice {inv.number} · {rupees(inv.total)}
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            From {trip.carrier} · received {dateTimeIST(inv.receivedAt)} · due {dateShort(inv.dueDate)}
          </p>
        </div>
        {statusChip}
      </div>
      <div className="mt-4 overflow-x-auto rounded-xl border border-line">
        <table className="w-full border-collapse text-sm" aria-label="Invoice lines">
          <tbody>
            <tr>
              <td className="border-b border-line-faint px-3.5 py-2.5">Freight</td>
              <td className="tabular border-b border-line-faint px-3.5 py-2.5 text-right">{rupees(inv.freight)}</td>
            </tr>
            <tr>
              <td className="border-b border-line-faint px-3.5 py-2.5">Detention</td>
              <td className="tabular border-b border-line-faint px-3.5 py-2.5 text-right">{rupees(inv.detention)}</td>
            </tr>
            <tr>
              <td className="border-b border-line-faint px-3.5 py-2.5">Claims deducted</td>
              <td className="tabular border-b border-line-faint px-3.5 py-2.5 text-right">
                {inv.claimDeduction ? `− ${rupees(inv.claimDeduction)}` : rupees(0)}
              </td>
            </tr>
            <tr>
              <td className="px-3.5 py-2.5 font-bold">Total payable</td>
              <td className="tabular px-3.5 py-2.5 text-right font-bold">{rupees(inv.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <ul aria-label="Checks" className="mt-3.5 flex flex-wrap gap-2">
        {inv.checks.map((c) => (
          <li key={c.label}>
            <Chip tone={c.ok ? 'success' : 'danger'}>
              {c.label}: {c.detail}
            </Chip>
          </li>
        ))}
      </ul>
      {trip.hardCopyPodForPayment && !trip.pod.hardCopy && (
        <p className="mt-3">
          <Chip tone="action">Hard copy required before payment</Chip>
        </p>
      )}
      <p className="mt-2 text-xs text-ink-muted">
        GST shown on the carrier&apos;s PDF; the rate and charge type are to be confirmed with accounts.
      </p>

      {inv.status === 'QUERIED' && (
        <p className="mt-4 rounded-xl bg-tone-danger-bg px-4 py-3 text-sm text-[#7A1616]">
          You queried this invoice: “{inv.queryReason}”. Waiting for a corrected invoice from {trip.carrier}.
        </p>
      )}

      {inv.status === 'RECEIVED' && (
        <>
          {failed.length > 0 && (
            <p className="mt-4 rounded-xl bg-tone-action-bg px-4 py-3 text-sm text-[#6B2E08]">
              <strong>Check before approving:</strong>{' '}
              {failed.map((c) => `${c.label.toLowerCase()} — ${c.detail}`).join('; ')}.
            </p>
          )}
          {blocked && (
            <p className="mt-3 rounded-xl bg-tone-progress-bg px-4 py-3 text-sm text-[#0B3F60]">
              {blocked} {inv.aboveThreshold ? 'It is in Approvals for someone who can.' : ''}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Button
              disabled={!!blocked}
              loading={busy === 'approve'}
              onClick={() =>
                run(
                  'approve',
                  `/trips/${trip.id}/invoice/approve`,
                  {},
                  { title: `Invoice ${inv.number} approved.`, text: 'Record the payment when it is done.' },
                )
              }
            >
              Approve {rupees(inv.total)}
            </Button>
            {!querying && (
              <Button variant="secondary" onClick={() => setQuerying(true)}>
                Query invoice
              </Button>
            )}
          </div>
        </>
      )}

      {inv.status === 'APPROVED' &&
        (needsHard ? (
          <div className="mt-4 flex flex-wrap items-center gap-2.5 rounded-xl bg-tone-action-bg px-4 py-3 text-sm text-[#6B2E08]">
            <span>Your POD rule needs the original LR before payment.</span>
            <Button
              size="sm"
              variant="secondary"
              loading={busy === 'hard'}
              onClick={() =>
                run('hard', `/trips/${trip.id}/pod/hard-copy`, {}, { title: 'Hard copy marked as received.' })
              }
            >
              Mark hard copy received
            </Button>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-3 rounded-xl bg-brand-soft p-4">
            <p className="text-sm">
              Pay {trip.carrier} by UPI or bank transfer, then record it here. The shipment closes and the payment is ready
              for Tally.
            </p>
            <ChoiceChips
              label="Paid by"
              options={[
                { value: 'UPI', label: 'UPI' },
                { value: 'BANK', label: 'Bank transfer' },
              ]}
              value={pay.mode}
              onChange={(v) => setPay({ ...pay, mode: v })}
            />
            <div className="max-w-[320px]">
              <TextField
                label={pay.mode === 'UPI' ? 'UPI reference' : 'Bank (UTR) reference'}
                required
                value={pay.reference}
                onChange={(e) => {
                  setPay({ ...pay, reference: e.target.value });
                  setErrors({});
                }}
                error={errors.reference}
              />
            </div>
            {blocked && <p className="text-sm text-[#0B3F60]">{blocked}</p>}
            <div className="flex flex-wrap gap-2.5">
              <Button
                disabled={!!blocked}
                loading={busy === 'pay'}
                onClick={async () =>
                  setErrors(
                    await run('pay', `/trips/${trip.id}/invoice/pay`, pay, {
                      title: `Payment of ${rupees(inv.total)} recorded.`,
                      text: 'Shipment closed.',
                    }),
                  )
                }
              >
                Record payment {rupees(inv.total)}
              </Button>
              {!querying && (
                <Button variant="secondary" onClick={() => setQuerying(true)}>
                  Query invoice
                </Button>
              )}
            </div>
          </div>
        ))}

      {querying && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl bg-brand-soft p-4">
          <TextField
            label="What is wrong with the invoice"
            required
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setErrors({});
            }}
            error={errors.reason}
            placeholder="e.g. Detention not agreed"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="danger"
              loading={busy === 'query'}
              onClick={async () => {
                const f = await run(
                  'query',
                  `/trips/${trip.id}/invoice/query`,
                  { reason },
                  { title: `Invoice ${inv.number} queried.`, text: 'The carrier is asked for a corrected invoice.' },
                );
                setErrors(f);
                if (!Object.keys(f).length) setQuerying(false);
              }}
            >
              Send query
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setQuerying(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {inv.status === 'PAID' && (
        <p className="mt-4 rounded-xl bg-tone-success-bg px-4 py-3 text-sm text-[#14532D]">
          Paid {inv.paidAt ? dateTimeIST(inv.paidAt) : ''} by {inv.paymentMode === 'UPI' ? 'UPI' : 'bank transfer'},
          reference {inv.paymentRef}. Shipment closed.
        </p>
      )}
    </Card>
  );
}
