'use client';

import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formErrors, useApi } from '@/hooks/useApi';
import { can } from '@/utils/auth.utils';
import { dateShort } from '@/utils/date.utils';
import { rupees } from '@/utils/format.utils';
import { openProtectedFile, photoProblem, postForm } from '@/utils/driver.utils';
import { ERR_BOX } from '@/constants/carrier.constants';
import { EXPENSE_CATEGORY_OPTIONS, EXPENSE_STATUS_UI } from '@/constants/driver.constants';
import type { LoadExpenses } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const label = (v: string) => EXPENSE_CATEGORY_OPTIONS.find((o) => o.value === v)?.label ?? v;

/**
 * Driver expenses on the load page (next to the advances). The desk can add one (approved at once); the ones the
 * driver submitted wait for the owner or accounts to approve or reject (a reason is needed to reject). Only approved
 * expenses count in the driver's settlement. Never part of the freight or the invoice.
 */
export function DriverExpensesCard({ tripId }: { tripId: string }) {
  const { user } = useAuth();
  const toast = useToast();
  const res = useApi<LoadExpenses>(`/carrier/loads/${tripId}/expenses`);
  const canAdd = can(user, 'expense.submit');
  const canReview = can(user, 'expense.review');
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState('DIESEL');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [remarks, setRemarks] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [rejecting, setRejecting] = useState('');
  const [reason, setReason] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const fileErr = photoProblem(file);

  const run = async (key: string, call: () => Promise<LoadExpenses>, done: string) => {
    setBusy(key);
    setError('');
    setFields({});
    try {
      res.setData(await call());
      toast({ tone: 'success', title: done });
      return true;
    } catch (err) {
      const e = formErrors(err);
      setFields(e.fields);
      setError(e.message);
      return false;
    } finally {
      setBusy('');
    }
  };
  const add = async () => {
    const f = new FormData();
    f.append('type', type);
    f.append('amount', amount);
    f.append('currency', 'INR');
    f.append('expenseDate', date);
    if (remarks.trim()) f.append('remarks', remarks.trim());
    if (file) f.append('receipt', file);
    const ok = await run('add', () => postForm<LoadExpenses>(`/carrier/loads/${tripId}/expenses`, f), 'Expense added.');
    if (ok) {
      setAdding(false);
      setAmount('');
      setRemarks('');
      setFile(null);
    }
  };
  const base = `/carrier/loads/${tripId}/expenses`;
  const data = res.data;

  return (
    <Card className="p-5" data-testid="driver-expenses-card">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">Driver expenses</h2>
          <p className="text-sm text-ink-muted">
            Diesel, toll and other costs on the road. Only approved expenses count in the driver&apos;s account.
          </p>
        </div>
        {data && (
          <div className="text-right text-sm">
            <div className="font-semibold">Approved {rupees(data.approvedTotal)}</div>
            {data.submittedTotal > 0 && <div className="text-ink-muted">Waiting {rupees(data.submittedTotal)}</div>}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className={ERR_BOX}>
          {error}
        </p>
      )}
      {res.loading && !data ? (
        <Skeleton lines={2} />
      ) : !data?.expenses.length ? (
        <p className="text-sm text-ink-muted">No expenses on this shipment yet.</p>
      ) : (
        <ul className="flex flex-col gap-2.5 text-sm">
          {data.expenses.map((x) => {
            const ui = EXPENSE_STATUS_UI[x.status];
            return (
              <li key={x.id} className="rounded-xl border border-line-faint p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {label(x.type)} · {x.amount != null ? rupees(x.amount) : ''}
                  </span>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                </div>
                <div className="text-xs text-ink-muted">
                  {x.expenseDate ? dateShort(x.expenseDate) : ''} · {x.source === 'DRIVER' ? 'from the driver' : 'added by your team'}
                  {x.createdBy ? ` (${x.createdBy})` : ''}
                </div>
                {x.remarks && <div className="mt-0.5">{x.remarks}</div>}
                {x.status === 'REJECTED' && x.rejectReason && (
                  <div className="mt-0.5 text-tone-danger">Rejected: {x.rejectReason}</div>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  {x.hasReceipt && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openProtectedFile(`${base}/${x.id}/receipt`).catch(() => undefined)}
                    >
                      View receipt
                    </Button>
                  )}
                  {canReview && x.status === 'SUBMITTED' && rejecting !== x.id && (
                    <>
                      <Button
                        size="sm"
                        loading={busy === `a${x.id}`}
                        onClick={() =>
                          run(`a${x.id}`, () => api<LoadExpenses>(`${base}/${x.id}/approve`, { method: 'POST', json: {} }), 'Expense approved.')
                        }
                      >
                        Approve
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => (setRejecting(x.id), setReason(''))}>
                        Reject
                      </Button>
                    </>
                  )}
                  {canAdd && x.source === 'CARRIER' && x.status === 'APPROVED' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busy === `d${x.id}`}
                      onClick={() =>
                        run(`d${x.id}`, () => api<LoadExpenses>(`${base}/${x.id}`, { method: 'DELETE' }), 'Expense removed.')
                      }
                    >
                      Remove
                    </Button>
                  )}
                </div>
                {rejecting === x.id && (
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <div className="min-w-[220px] flex-1">
                      <TextField
                        label="Reason for rejecting"
                        required
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        error={fields.reason}
                      />
                    </div>
                    <Button
                      loading={busy === `r${x.id}`}
                      disabled={!reason.trim()}
                      onClick={async () => {
                        if (
                          await run(
                            `r${x.id}`,
                            () => api<LoadExpenses>(`${base}/${x.id}/reject`, { method: 'POST', json: { reason } }),
                            'Expense rejected. The driver is told.',
                          )
                        )
                          setRejecting('');
                      }}
                    >
                      Reject expense
                    </Button>
                    <Button variant="ghost" onClick={() => setRejecting('')}>
                      Cancel
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canAdd &&
        (adding ? (
          <div className="mt-3 rounded-xl border border-line-faint p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <SelectField label="Category" value={type} onChange={(e) => setType(e.target.value)} error={fields.type}>
                {EXPENSE_CATEGORY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </SelectField>
              <TextField
                label="Amount (Rs.)"
                required
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                error={fields.amount}
              />
              <TextField
                label="Date"
                required
                type="date"
                max={today()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                error={fields.expenseDate}
              />
              <TextField
                label="Remarks"
                optional
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                error={fields.remarks}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <input
                ref={input}
                type="file"
                accept="image/*,application/pdf"
                className="sr-only"
                tabIndex={-1}
                aria-label="Receipt"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <Button type="button" size="sm" variant="secondary" onClick={() => input.current?.click()}>
                {file ? 'Change receipt' : 'Add receipt (optional)'}
              </Button>
              {file && <span className="text-xs text-ink-muted">{file.name}</span>}
              {fileErr && <span className="text-xs font-semibold text-tone-danger">{fileErr}</span>}
            </div>
            <div className="mt-3 flex gap-2.5">
              <Button loading={busy === 'add'} disabled={!amount || !!fileErr} onClick={add}>
                Add expense
              </Button>
              <Button variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button className="mt-3" variant="secondary" onClick={() => setAdding(true)}>
            Add an expense
          </Button>
        ))}
    </Card>
  );
}
