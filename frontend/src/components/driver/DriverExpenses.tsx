'use client';

import { useRef, useState } from 'react';
import type { DriverExpenseRow, DriverTrip } from '@/types/driver.types';
import { EXPENSE_CATEGORY_OPTIONS, EXPENSE_STATUS_UI } from '@/constants/driver.constants';
import { rupees } from '@/utils/format.utils';
import { dateShort } from '@/utils/date.utils';
import { openProtectedFile, photoProblem, postForm } from '@/utils/driver.utils';
import { formErrors } from '@/hooks/useApi';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { SelectField, TextField } from '@/components/ui/Field';
import { Section } from '@/components/portal/PortalBits';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** Expenses on the trip page: what the driver spent (diesel, toll ...). They wait for the carrier to approve; never part of freight. */
export function DriverExpenses({ trip: t, onChanged }: { trip: DriverTrip; onChanged: (rows: DriverExpenseRow[], approvedTotal: number) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState('DIESEL');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [remarks, setRemarks] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const fileErr = photoProblem(file);

  const submit = async () => {
    setBusy(true);
    setError('');
    setFields({});
    try {
      const f = new FormData();
      f.append('type', type);
      f.append('amount', amount);
      f.append('currency', 'INR');
      f.append('expenseDate', date);
      if (remarks.trim()) f.append('remarks', remarks.trim());
      if (file) f.append('receipt', file);
      const res = await postForm<{ expenses: DriverExpenseRow[]; approvedTotal: number }>(`/driver/trips/${t.id}/expenses`, f);
      onChanged(res.expenses, res.approvedTotal);
      toast({ tone: 'success', title: 'Expense sent for approval.' });
      setOpen(false);
      setAmount('');
      setRemarks('');
      setFile(null);
    } catch (err) {
      const e = formErrors(err);
      setFields(e.fields);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Expenses">
      {t.expenses.length === 0 ? (
        <p className="text-sm text-ink-muted">No expenses added on this trip.</p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="driver-expenses">
          {t.expenses.map((x) => {
            const ui = EXPENSE_STATUS_UI[x.status];
            return (
              <li key={x.id} className="rounded-lg border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[15px] font-semibold">
                    {EXPENSE_CATEGORY_OPTIONS.find((o) => o.value === x.type)?.label ?? x.type} ·{' '}
                    {x.amount != null ? rupees(x.amount) : ''}
                  </p>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                </div>
                <p className="text-xs text-ink-muted">
                  {x.expenseDate ? dateShort(x.expenseDate) : ''}
                  {x.source === 'CARRIER' ? ' · added by your office' : ''}
                </p>
                {x.remarks && <p className="text-sm text-ink-soft">{x.remarks}</p>}
                {x.status === 'REJECTED' && x.rejectReason && (
                  <p className="text-sm text-tone-danger">Reason: {x.rejectReason}</p>
                )}
                {x.hasReceipt && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openProtectedFile(`/driver/trips/${t.id}/expenses/${x.id}/receipt`).catch(() => undefined)}
                  >
                    View receipt
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {t.expenses.length > 0 && (
        <p className="mt-2 text-sm text-ink-soft">Approved so far: {rupees(t.expenseApprovedTotal)}</p>
      )}
      {!open ? (
        <Button className="mt-3 min-h-[48px] w-full" variant="secondary" onClick={() => setOpen(true)}>
          Add an expense
        </Button>
      ) : (
        <div className="mt-3 flex flex-col gap-3 rounded-lg border border-line p-3">
          {error && (
            <p role="alert" className="text-sm font-semibold text-tone-danger">
              {error}
            </p>
          )}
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
            maxLength={200}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            error={fields.remarks}
          />
          <div>
            <label htmlFor="expense-receipt" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
              Receipt photo <span className="font-normal text-ink-muted">(optional)</span>
            </label>
            <input
              id="expense-receipt"
              ref={input}
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full min-h-[44px] rounded-btn border border-line-strong bg-white p-2 text-sm"
            />
            {fileErr && <p className="mt-1.5 text-xs font-semibold text-tone-danger">{fileErr}</p>}
          </div>
          <div className="flex gap-2">
            <Button className="min-h-[48px] flex-1" loading={busy} disabled={!amount || !!fileErr} onClick={submit}>
              Send for approval
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}
