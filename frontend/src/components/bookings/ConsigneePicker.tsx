'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { prettyPhone } from '@/utils/format.utils';
import { EMPTY_CONSIGNEE_FORM } from '@/constants/consignee.constants';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { ConsigneeFormFields } from '@/components/masters/ConsigneeFormFields';
import type { Consignee, ConsigneeForm } from '@/types/consignee.types';

interface Props {
  consigneeId: string;
  label: string;
  error?: string;
  onPick: (c: Consignee | null) => void;
}

/** Searchable consignee field on the booking form, with "+ New consignee" inline create. */
export function ConsigneePicker({ consigneeId, label, error, onPick }: Props) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Consignee[]>([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<ConsigneeForm>(EMPTY_CONSIGNEE_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    const t = window.setTimeout(() => {
      api<{ consignees: Consignee[] }>(`/consignees?q=${encodeURIComponent(q.trim())}`)
        .then((r) => live && setOptions(r.consignees.slice(0, 8)))
        .catch(() => live && setOptions([]));
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, open]);

  const choose = (c: Consignee) => {
    onPick(c);
    setOpen(false);
    setQ('');
  };

  const startCreate = () => {
    setForm({ ...EMPTY_CONSIGNEE_FORM, name: q.trim() });
    setErrors({});
    setFormError('');
    setCreating(true);
    setOpen(false);
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // the drawer sits inside the booking form
    setBusy(true);
    setFormError('');
    try {
      const r = await api<{ consignee: Consignee }>('/consignees', { method: 'POST', json: form });
      setCreating(false);
      choose(r.consignee);
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold text-ink">
        Consignee <span className="font-normal text-ink-muted">(optional)</span>
      </div>
      {consigneeId ? (
        <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-line bg-brand-tint/40 px-3 py-2.5">
          <span className="text-sm font-semibold text-ink" data-testid="consignee-picked">
            {label}
          </span>
          <Button size="sm" variant="ghost" onClick={() => onPick(null)}>
            Change
          </Button>
        </div>
      ) : (
        <div className="relative">
          <input
            type="search"
            aria-label="Search consignees"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault();
            }}
            placeholder="Search by name, code or phone"
            className="h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
          />
          {open && (
            <ul role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-white shadow-float">
              {options.map((c) => (
                <li key={c.id} role="option" aria-selected={false}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(c)}
                    className="flex w-full flex-col items-start px-3 py-2 text-left hover:bg-brand-tint"
                  >
                    <span className="text-sm font-semibold">{c.name}</span>
                    <span className="text-xs text-ink-muted">
                      {[c.code, c.city, c.mobile && prettyPhone(c.mobile)].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={startCreate}
                  className="w-full border-t border-line-faint px-3 py-2 text-left text-sm font-semibold text-brand hover:bg-brand-tint"
                >
                  + New consignee{q.trim() ? ` "${q.trim()}"` : ''}
                </button>
              </li>
            </ul>
          )}
        </div>
      )}
      {error && <p className="mt-1 text-xs text-tone-danger">{error}</p>}
      <p className="mt-1.5 text-xs text-ink-muted">The consignee gets updates and confirms receipt.</p>
      {creating &&
        createPortal(
          <Drawer
            open
            title="New consignee"
            subtitle="Saved to your Consignee master."
            onClose={() => setCreating(false)}
            onSubmit={create}
            footer={
              <Button type="submit" loading={busy}>
                Save and select
              </Button>
            }
          >
            {formError && (
              <p role="alert" className="text-sm text-tone-danger">
                {formError}
              </p>
            )}
            <ConsigneeFormFields
              compact
              form={form}
              errors={errors}
              onChange={(k, v) => {
                setForm((f) => ({ ...f, [k]: v }));
                setErrors((x) => ({ ...x, [k]: '' }));
              }}
            />
          </Drawer>,
          document.body,
        )}
    </div>
  );
}
