'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { prettyPhone } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { formErrors, useApi } from '@/hooks/useApi';
import { CONSIGNEE_ACTION_LABELS, CONSIGNEE_LOCKED_STATUSES } from '@/constants/trip.constants';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { FormError } from '@/hooks/useDrawerForm';
import { CONTACT_ROLE_LABEL } from '@/constants/master.constants';
import type { Consignee, ConsigneeFull } from '@/types/master.types';
import type { ConsigneeHistoryRow, TripPanelProps, TripPlace } from '@/types/trip.types';

const PRE_AWARD = ['REQUEST_RECEIVED', 'BOOKED', 'QUOTES_REQUESTED', 'QUOTES_RECEIVED'];

const placeLine = (p: TripPlace) => [p.line1, p.line2, p.area, p.city, p.state, p.postalCode].filter(Boolean).join(', ');

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

/**
 * Parties: who sends (consignor and the pickup) and who receives (consignee, delivery location, receiving contact).
 * The consignee, its location and contact can be changed until delivery (the location only before a carrier is awarded).
 */
export function PartiesCard({ trip, onChanged }: TripPanelProps) {
  const { user } = useAuth();
  const toast = useToast();
  const c = trip.consignee;
  const from = trip.consignor;
  const locked = CONSIGNEE_LOCKED_STATUSES.includes(trip.status);
  const canAssign = can(user, 'shipment.assign_consignee') && !locked;
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState('');
  const [locationId, setLocationId] = useState('');
  const [contactId, setContactId] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<ConsigneeHistoryRow[]>(trip.consigneeHistory ?? []);
  const options = useApi<{ consignees: Consignee[] }>(editing ? '/consignees' : null);
  const picked = useApi<{ consignee: ConsigneeFull }>(editing && choice ? `/consignees/${choice}` : null);
  const locations = (picked.data?.consignee.id === choice ? picked.data.consignee.locations : []).filter((l) => l.isActive);
  const contacts = (picked.data?.consignee.id === choice ? picked.data.consignee.contacts : []).filter((x) => x.isActive);
  const canMoveDrop = PRE_AWARD.includes(trip.status);

  useEffect(() => setHistory(trip.consigneeHistory ?? []), [trip.id, trip.consigneeHistory]);

  const put = async () =>
    api<{ ok: boolean; changed: boolean; history: ConsigneeHistoryRow[] }>(`/trips/${trip.id}/consignee`, {
      method: 'PUT',
      json: {
        consigneeId: choice || null,
        reason: reason.trim(),
        locationId: canMoveDrop && locationId ? locationId : undefined,
        contactId: contactId || undefined,
      },
    });

  const save = async () => {
    setBusy(true);
    setError('');
    setErrors({});
    try {
      const r = await put();
      setHistory(r.history);
      toast({ tone: 'success', title: r.changed ? 'Parties updated.' : 'Nothing changed.' });
      setEditing(false);
      setReason('');
      if (r.changed) onChanged();
    } catch (err) {
      const f = formErrors(err);
      setErrors(f.fields);
      setError(f.message);
    } finally {
      setBusy(false);
    }
  };

  const active = (options.data?.consignees ?? []).filter((x) => x.isActive);
  const place = c?.deliveryLocation ?? null;
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Parties</h2>
        {canAssign && !editing && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setChoice(c?.id ?? '');
              setLocationId(c?.deliveryLocation?.id ?? '');
              setContactId(c?.contact?.id ?? '');
              setEditing(true);
            }}
          >
            {c ? 'Change consignee' : 'Set consignee'}
          </Button>
        )}
      </div>
      {from && (
        <section aria-label="Consignor" className="mb-4">
          <h3 className="mb-1.5 text-[13px] font-semibold uppercase tracking-wide text-ink-muted">Consignor (sender)</h3>
          <dl className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-1.5 text-sm">
            <Row label="Name">
              <span className="font-semibold">{from.name}</span>
            </Row>
            <Row label="GSTIN">{from.gstin ?? '—'}</Row>
            <Row label="PAN">{from.pan ?? '—'}</Row>
            {from.address && <Row label="Office">{from.address}</Row>}
            {from.pickup && (
              <Row label="Pickup">
                {from.pickup.name}, {placeLine(from.pickup)}
                {from.pickup.contactName ? ` · ${from.pickup.contactName}` : ''}
              </Row>
            )}
          </dl>
        </section>
      )}
      <section aria-label="Consignee" className={from ? 'border-t border-line-faint pt-3' : ''}>
        <h3 className="mb-1.5 text-[13px] font-semibold uppercase tracking-wide text-ink-muted">Consignee (receiver)</h3>
        {c ? (
          <dl className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-1.5 text-sm">
            <Row label="Name">
              <span className="font-semibold">{c.name}</span> <span className="text-ink-muted">({c.number})</span>
            </Row>
            {c.legalName && c.legalName !== c.name && <Row label="Legal name">{c.legalName}</Row>}
            <Row label="GSTIN">{c.gstin ?? (c.gstRegType === 'UNREGISTERED' ? 'Unregistered' : '—')}</Row>
            {c.pan && <Row label="PAN">{c.pan}</Row>}
            {c.line1 && (
              <Row label="Registered">{[c.line1, c.line2, c.area, c.city, c.state, c.postalCode].filter(Boolean).join(', ')}</Row>
            )}
            <Row label="Delivery">
              {place ? (
                <>
                  <span className="font-semibold">{place.name}</span>, {placeLine(place)}
                  {place.instructions && <div className="text-xs text-ink-muted">{place.instructions}</div>}
                </>
              ) : trip.drop ? (
                `${trip.drop.name}, ${trip.drop.line1}, ${trip.drop.city}`
              ) : (
                '—'
              )}
            </Row>
            {c.contact ? (
              <Row label="Receiving">
                {c.contact.name} ({CONTACT_ROLE_LABEL[c.contact.role] ?? c.contact.role})
                {[c.contact.phone ? prettyPhone(c.contact.phone) : '', c.contact.email ?? ''].filter(Boolean).length > 0 &&
                  ` · ${[c.contact.phone ? prettyPhone(c.contact.phone) : '', c.contact.email ?? ''].filter(Boolean).join(' · ')}`}
              </Row>
            ) : (
              (c.contactName || c.phone || c.email) && (
                <Row label="Contact">
                  {[c.contactName, c.phone ? prettyPhone(c.phone) : '', c.email ?? ''].filter(Boolean).join(' · ')}
                </Row>
              )
            )}
          </dl>
        ) : (
          <div className="text-sm">
            {trip.drop && (
              <p>
                Delivery: {trip.drop.name}, {trip.drop.line1}, {trip.drop.city}
              </p>
            )}
            <p className="text-ink-muted">No consignee set. The receiver contact on the shipment still gets the ETA.</p>
            {trip.receiverContact && <p>Receiver: {trip.receiverContact}</p>}
          </div>
        )}
      </section>
      {editing && (
        <div className="mt-3 flex flex-col gap-3 rounded-xl bg-brand-soft p-3.5">
          <FormError message={error} />
          <SelectField
            label="Consignee"
            value={choice}
            onChange={(e) => {
              setChoice(e.target.value);
              setLocationId('');
              setContactId('');
            }}
            error={errors.consigneeId}
          >
            <option value="">{c ? 'None (remove consignee)' : 'Choose consignee'}</option>
            {active.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.number})
              </option>
            ))}
          </SelectField>
          {choice && locations.length > 0 && (
            <SelectField
              label="Delivery location"
              optional
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              error={errors.locationId}
              disabled={!canMoveDrop}
              help={
                canMoveDrop
                  ? 'Must be in the same city as the booked drop.'
                  : 'Fixed once a carrier is awarded.'
              }
            >
              <option value="">Keep the current drop</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}, {l.city}
                </option>
              ))}
            </SelectField>
          )}
          {choice && contacts.length > 0 && (
            <SelectField label="Receiving contact" optional value={contactId} onChange={(e) => setContactId(e.target.value)} error={errors.contactId}>
              <option value="">None</option>
              {contacts.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({CONTACT_ROLE_LABEL[x.role] ?? x.role})
                </option>
              ))}
            </SelectField>
          )}
          {c && choice !== c.id && (
            <TextField
              label="Reason for the change"
              required
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setErrors((x) => ({ ...x, reason: '' }));
              }}
              error={errors.reason}
              placeholder="e.g. Goods now go to the Pune warehouse"
            />
          )}
          <div className="flex gap-2">
            <Button size="sm" loading={busy} onClick={save}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {history.length > 0 && (
        <ul aria-label="Consignee history" className="mt-3 flex flex-col gap-1.5 border-t border-line-faint pt-3 text-[13px]">
          {history.map((h, i) => (
            <li key={i}>
              <strong>{CONSIGNEE_ACTION_LABELS[h.action] ?? h.action}</strong>
              {h.from ? ` from ${h.from}` : ''}
              {h.to ? ` to ${h.to}` : ''} · {h.by} · {dateTimeIST(h.at)}
              {h.reason ? <span className="text-ink-muted"> — {h.reason}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
