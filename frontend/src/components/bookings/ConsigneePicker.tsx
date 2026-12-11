'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { ConsigneeDrawer } from '@/components/masters/ConsigneeDrawer';
import type { SectionProps } from '@/components/bookings/RouteSection';
import type { Address, Consignee } from '@/types/master.types';

/**
 * Optional "Consignee" field: search as you type, pick one, or add a new one without leaving the booking.
 * Picking a consignee with a default drop address fills the drop when none is chosen yet.
 */
export function ConsigneePicker({ form, errors, set, drops }: Pick<SectionProps, 'form' | 'errors' | 'set'> & { drops: Address[] }) {
  const { user } = useAuth();
  const listId = useId();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Consignee[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [drawer, setDrawer] = useState<'new' | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const canView = can(user, 'consignee.view');
  const canCreate = can(user, 'consignee.create');

  useEffect(() => {
    if (!open || !canView) return;
    let stale = false;
    const t = window.setTimeout(async () => {
      setLoading(true);
      try {
        const r = await api<{ consignees: Consignee[] }>(`/consignees?q=${encodeURIComponent(q.trim())}`);
        if (!stale) setResults(r.consignees.slice(0, 8));
      } catch {
        if (!stale) setResults([]);
      } finally {
        if (!stale) setLoading(false);
      }
    }, 250);
    return () => {
      stale = true;
      window.clearTimeout(t);
    };
  }, [q, open, canView]);

  useEffect(() => {
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);

  if (!canView) return null;

  const pick = (c: Consignee) => {
    set('consigneeId', c.id);
    set('consigneeLabel', `${c.name} (${c.number})`);
    const d = c.defaultAddress?.id;
    if (d && !form.dropAddressId && drops.some((a) => a.id === d)) set('dropAddressId', d);
    setQ('');
    setOpen(false);
    setDrawer(null);
  };
  const clear = () => {
    set('consigneeId', '');
    set('consigneeLabel', '');
  };

  return (
    <div ref={box} className="relative">
      {form.consigneeId ? (
        <div>
          <div className="mb-1.5 text-[13px] font-semibold text-ink-soft">
            Consignee <span className="font-normal text-ink-muted">(optional)</span>
          </div>
          <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 rounded-btn border border-line-strong bg-white px-3 text-sm">
            <span className="font-semibold">{form.consigneeLabel}</span>
            <Button size="sm" variant="ghost" onClick={clear} aria-label="Remove consignee">
              Change
            </Button>
          </div>
        </div>
      ) : (
        <TextField
          label="Consignee"
          optional
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          autoComplete="off"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          error={errors.consigneeId}
          placeholder="Search by name, company, contact or phone"
          help="Who receives the goods. They see this shipment in the consignee portal."
        />
      )}
      {open && !form.consigneeId && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Consignees"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-line bg-white py-1 shadow-lg"
        >
          {results.map((c) => (
            <li key={c.id} role="option" aria-selected={false}>
              <button
                type="button"
                onClick={() => pick(c)}
                className="flex min-h-[44px] w-full flex-col px-3 py-1.5 text-left text-sm hover:bg-brand-soft focus:bg-brand-soft focus:outline-none"
              >
                <span className="font-semibold">
                  {c.name} <span className="font-normal text-ink-muted">({c.number})</span>
                </span>
                <span className="text-xs text-ink-muted">
                  {[c.contactName, c.phone, c.city].filter(Boolean).join(' · ') || 'No contact details'}
                </span>
              </button>
            </li>
          ))}
          {!loading && results.length === 0 && <li className="px-3 py-2 text-sm text-ink-muted">No consignee matches.</li>}
          {canCreate && (
            <li>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setDrawer('new');
                }}
                className="min-h-[44px] w-full border-t border-line-faint px-3 py-1.5 text-left text-sm font-semibold text-brand-dark hover:bg-brand-soft focus:bg-brand-soft focus:outline-none"
              >
                + New consignee{q.trim() ? ` “${q.trim()}”` : ''}
              </button>
            </li>
          )}
        </ul>
      )}
      <ConsigneeDrawer
        target={drawer}
        initialName={q.trim()}
        onClose={() => setDrawer(null)}
        onSaved={(c) => pick(c)}
        onUseExisting={async (d) => {
          try {
            const { consignee } = await api<{ consignee: Consignee }>(`/consignees/${d.id}`);
            pick(consignee);
          } catch {
            setDrawer(null);
          }
        }}
      />
    </div>
  );
}
