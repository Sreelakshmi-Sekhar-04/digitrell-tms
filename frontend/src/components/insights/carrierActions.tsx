'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { api, ApiError, uploadFile } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Card';
import { rupees } from '@/utils/format.utils';
import { prettyDate } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
import { DelayReasonFields } from '@/components/carrier/road/DelayReasonFields';
import type { CarrierActiveRow, CarrierApproval, CarrierHomeRes, Driver, LoadSummary, Truck } from '@/types/carrier.types';
import type { CarrierIntelligence, InsightItem } from '@/types/intelligence.types';
import {
  Confirm,
  ItemRow,
  List,
  Note,
  rowBtn,
  type ActionProps,
  type ActionRegistry,
  type ActionStep,
  type Ctx,
} from './insightActionKit';

/**
 * Carrier insight code -> the steps shown under "Recommended fix". Every step lists the items behind the insight and
 * lets the person act in place through an existing carrier endpoint (role, company and money rules are enforced there).
 * Anything that sends, approves or spends goes through a Confirm step first; then ctx.act gives the toast, the green
 * check and the reload. The link to the full page stays secondary.
 */

const inputCls = 'h-11 w-full rounded-btn border border-line-strong bg-surface px-3 text-sm';

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-[160px] flex-1 flex-col gap-1 text-xs font-medium">
      {label}
      {children}
    </label>
  );
}

/** Loads a list with the same loading and error states everywhere. */
function Loaded<T>({ res, children }: { res: { data: T | null; error: string | null }; children: (d: T) => ReactNode }) {
  if (!res.data) return res.error ? <Note>{res.error}</Note> : <Skeleton lines={3} />;
  return <>{children(res.data)}</>;
}

// ---------- Running late: post a location and a new ETA ----------

function TripUpdates({ item, intel, ctx, all }: { item: InsightItem; intel: CarrierIntelligence; ctx: Ctx; all?: boolean }) {
  const [asking, setAsking] = useState<string | null>(null);
  const [place, setPlace] = useState('');
  const [eta, setEta] = useState('');
  const [cat, setCat] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Hint only: the server decides and answers 422 REASON_REQUIRED, whose field errors show under the form.
  const needed = !!errors.category;
  const trips = intel.operational.attentionTrips.filter((t) =>
    all ? true : item.code === 'DELAYED_TRIPS' ? t.health === 'delayed' : t.health === 'at-risk',
  );
  if (!trips.length) return <Note>No trip needs an update right now.</Note>;
  return (
    <List label="Trips to update">
      {trips.map((t) => (
        <ItemRow
          key={t.tripId}
          done={ctx.done.has(t.tripId)}
          title={`${t.shipment} · ${t.lane}`}
          sub={`${t.hoursLate != null ? `${t.hoursLate} h late · ` : ''}${t.reasons.join(', ')}`}
          actions={
            <>
              <Button
                size="sm"
                variant="secondary"
                className="min-h-[36px] touch:min-h-[44px]"
                onClick={() => {
                  setAsking(t.tripId);
                  setPlace('');
                  setEta('');
                  setCat('');
                  setNote('');
                  setErrors({});
                }}
              >
                Post update
              </Button>
              <Link href={`/carrier/shipments/${t.tripId}`} className={rowBtn}>
                Open
              </Link>
            </>
          }
          confirm={
            asking === t.tripId && (
              <div className="mt-2 flex flex-col gap-2">
                <div className="flex flex-wrap gap-3">
                  <Labelled label="Where is the truck now">
                    <input value={place} maxLength={80} onChange={(e) => setPlace(e.target.value)} className={inputCls} />
                  </Labelled>
                  <Labelled label="New expected arrival (optional)">
                    <input type="datetime-local" value={eta} onChange={(e) => setEta(e.target.value)} className={inputCls} />
                  </Labelled>
                </div>
                {eta && (
                  <DelayReasonFields
                    category={cat}
                    note={note}
                    required={needed}
                    errors={errors}
                    onCategory={setCat}
                    onNote={setNote}
                  />
                )}
                <Confirm
                  text={`Post this update on ${t.shipment}? The shipper sees the location${eta ? ' and the new arrival time' : ''}.`}
                  confirmLabel="Post update"
                  busy={ctx.busy === t.tripId}
                  onCancel={() => setAsking(null)}
                  onConfirm={() =>
                    ctx
                      .act(
                        t.tripId,
                        async () => {
                          setErrors({});
                          try {
                            await api(`/carrier/loads/${t.tripId}/events`, {
                              method: 'POST',
                              json: {
                                type: 'LOCATION',
                                location: place.trim(),
                                eta: eta ? new Date(eta).toISOString() : undefined,
                                reason: eta && cat ? { category: cat, note: note.trim() || undefined } : undefined,
                              },
                            });
                          } catch (err) {
                            if (err instanceof ApiError) setErrors(err.body.fields ?? {});
                            throw err;
                          }
                        },
                        `Update posted on ${t.shipment}.`,
                      )
                      .then(() => setAsking(null))
                  }
                />
              </div>
            )
          }
        />
      ))}
    </List>
  );
}

const trips: ActionStep = (p) =>
  p.intel ? <TripUpdates item={p.item} intel={p.intel as CarrierIntelligence} ctx={p.ctx} /> : null;
const lateTrips: ActionStep = (p) =>
  p.intel ? <TripUpdates item={p.item} intel={p.intel as CarrierIntelligence} ctx={p.ctx} all /> : null;

// ---------- Delivered, POD not accepted: upload the signed copy ----------

const podRow = (t: CarrierActiveRow) => t.status === 'DELIVERED' && !t.podAcceptedAt;

function PodItems({ ctx }: { ctx: Ctx }) {
  const res = useApi<CarrierHomeRes>('/carrier/home');
  const [asking, setAsking] = useState<string | null>(null);
  const [lr, setLr] = useState('');
  const [file, setFile] = useState<File | null>(null);
  return (
    <Loaded res={res}>
      {(d) => {
        const rows = d.activeTrips.filter(podRow);
        if (!rows.length) return <Note>No delivered trip is waiting for a POD.</Note>;
        return (
          <List label="Delivered trips waiting for POD">
            {rows.map((t) => {
              const sent = t.documents.some((x) => x.kind === 'POD');
              return (
                <ItemRow
                  key={t.id}
                  done={ctx.done.has(t.id)}
                  title={`${t.number} · ${t.origin ?? '?'} → ${t.destination ?? '?'}`}
                  sub={`${t.shipper} · delivered ${t.deliveredAt ? ago(t.deliveredAt) : ''}${sent ? ' · POD sent, waiting for the shipper to accept' : ''}`}
                  actions={
                    <>
                      {!sent && (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="min-h-[36px] touch:min-h-[44px]"
                          onClick={() => {
                            setAsking(t.id);
                            setLr('');
                            setFile(null);
                          }}
                        >
                          Upload POD
                        </Button>
                      )}
                      <Link href={`/carrier/shipments/${t.id}`} className={rowBtn}>
                        Open
                      </Link>
                    </>
                  }
                  confirm={
                    asking === t.id && (
                      <div className="mt-2 flex flex-col gap-2">
                        <div className="flex flex-wrap gap-3">
                          <Labelled label="LR number on the signed copy">
                            <input value={lr} maxLength={30} onChange={(e) => setLr(e.target.value)} className={inputCls} />
                          </Labelled>
                          <Labelled label="Photo or PDF (optional)">
                            <input
                              type="file"
                              accept="image/*,application/pdf"
                              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                              className="text-sm"
                            />
                          </Labelled>
                        </div>
                        <Confirm
                          text={`Send the POD for ${t.number} to ${t.shipper}?`}
                          confirmLabel="Send POD"
                          busy={ctx.busy === t.id}
                          onCancel={() => setAsking(null)}
                          onConfirm={() => {
                            const fd = new FormData();
                            fd.append('lrNumber', lr.trim());
                            if (file) fd.append('photo', file);
                            return ctx
                              .act(t.id, () => api(`/carrier/loads/${t.id}/pod`, { method: 'POST', body: fd }), `POD sent for ${t.number}.`)
                              .then(() => setAsking(null));
                          }}
                        />
                      </div>
                    )
                  }
                />
              );
            })}
          </List>
        );
      }}
    </Loaded>
  );
}

// ---------- Truck papers and licences: save the renewed expiry date ----------

function TruckDocItems({ ctx, expired }: { ctx: Ctx; expired: boolean }) {
  const res = useApi<{ trucks: Truck[] }>('/carrier/trucks');
  const [asking, setAsking] = useState<string | null>(null);
  const [date, setDate] = useState('');
  const [file, setFile] = useState<File | null>(null);
  return (
    <Loaded res={res}>
      {(d) => {
        const rows = d.trucks.flatMap((t) =>
          t.docs
            .filter((x) => (expired ? x.state === 'EXPIRED' : x.state === 'EXPIRING'))
            .map((x) => ({ t, x, k: `${t.id}:${x.key}` })),
        );
        if (!rows.length) return <Note>No truck document needs renewing right now.</Note>;
        return (
          <List label="Truck documents to renew">
            {rows.map(({ t, x, k }) => (
              <ItemRow
                key={k}
                done={ctx.done.has(k)}
                title={`${t.number} · ${x.label}`}
                sub={`${x.state === 'EXPIRED' ? 'Expired' : 'Expires'} ${prettyDate(x.expiry)}`}
                actions={
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-[36px] touch:min-h-[44px]"
                    onClick={() => {
                      setAsking(k);
                      setDate('');
                      setFile(null);
                    }}
                  >
                    Save renewal
                  </Button>
                }
                confirm={
                  asking === k && (
                    <div className="mt-2 flex flex-col gap-2">
                      <div className="flex flex-wrap gap-3">
                        <Labelled label={`New ${x.label} expiry date`}>
                          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                        </Labelled>
                        <Labelled label="Photo or PDF of the renewed paper (optional)">
                          <input
                            type="file"
                            accept="image/*,application/pdf"
                            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                            className="text-sm"
                          />
                        </Labelled>
                      </div>
                      <Confirm
                        text={`Save ${date ? prettyDate(date) : 'the new date'} as the ${x.label} expiry of ${t.number}?`}
                        confirmLabel="Save renewal"
                        busy={ctx.busy === k}
                        onCancel={() => setAsking(null)}
                        onConfirm={() =>
                          ctx
                            .act(
                              k,
                              async () => {
                                if (file) await uploadFile(`/carrier/trucks/${t.id}/documents/${x.key}`, file).promise;
                                await api(`/carrier/trucks/${t.id}`, { method: 'PATCH', json: { [x.key]: date } });
                              },
                              `${x.label} for ${t.number} renewed.`,
                            )
                            .then(() => setAsking(null))
                        }
                      />
                    </div>
                  )
                }
              />
            ))}
          </List>
        );
      }}
    </Loaded>
  );
}

function LicenceItems({ ctx }: { ctx: Ctx }) {
  const res = useApi<{ drivers: Driver[] }>('/carrier/drivers');
  const [asking, setAsking] = useState<string | null>(null);
  const [date, setDate] = useState('');
  return (
    <Loaded res={res}>
      {(d) => {
        const rows = d.drivers.filter((x) => x.licenceState === 'EXPIRING' || x.licenceState === 'EXPIRED');
        if (!rows.length) return <Note>No driver licence needs renewing right now.</Note>;
        return (
          <List label="Driver licences to renew">
            {rows.map((x) => (
              <ItemRow
                key={x.id}
                done={ctx.done.has(x.id)}
                title={x.name}
                sub={`Licence ${x.licenceState === 'EXPIRED' ? 'expired' : 'expires'} ${prettyDate(x.licenceExpiry)}`}
                actions={
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-[36px] touch:min-h-[44px]"
                    onClick={() => {
                      setAsking(x.id);
                      setDate('');
                    }}
                  >
                    Save renewal
                  </Button>
                }
                confirm={
                  asking === x.id && (
                    <div className="mt-2 flex flex-col gap-2">
                      <Labelled label="New licence expiry date">
                        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                      </Labelled>
                      <Confirm
                        text={`Save ${date ? prettyDate(date) : 'the new date'} as ${x.name}'s licence expiry?`}
                        confirmLabel="Save renewal"
                        busy={ctx.busy === x.id}
                        onCancel={() => setAsking(null)}
                        onConfirm={() =>
                          ctx
                            .act(
                              x.id,
                              () => api(`/carrier/drivers/${x.id}`, { method: 'PATCH', json: { licenceExpiry: date } }),
                              `${x.name}'s licence renewed.`,
                            )
                            .then(() => setAsking(null))
                        }
                      />
                    </div>
                  )
                }
              />
            ))}
          </List>
        );
      }}
    </Loaded>
  );
}

// ---------- Open requests: accept at the contract rate or pass ----------

function OpenRequests({ item, intel, ctx }: { item: InsightItem; intel: CarrierIntelligence | null; ctx: Ctx }) {
  const res = useApi<{ loads: LoadSummary[] }>('/carrier/loads?group=action');
  const [asking, setAsking] = useState<{ id: string; kind: 'accept' | 'pass' } | null>(null);
  const idleTypes = new Set(item.code === 'IDLE_TRUCKS' ? (intel?.operational.fleet.idle ?? []).map((t) => t.truckType) : []);
  return (
    <Loaded res={res}>
      {(d) => {
        const rows = d.loads
          .filter((l) => l.panel === 'offer')
          .sort((a, b) => Number(idleTypes.has(b.truckType ?? '')) - Number(idleTypes.has(a.truckType ?? '')));
        if (!rows.length) return <Note>No open request is waiting for you.</Note>;
        return (
          <List label="Open requests">
            {rows.map((l) => {
              const offer = l.panel === 'offer' && l.amount != null;
              return (
                <ItemRow
                  key={l.id}
                  done={ctx.done.has(l.id)}
                  title={`${l.number} · ${l.origin ?? '?'} → ${l.destination ?? '?'}`}
                  sub={`${l.shipper}${l.truckType ? ` · ${l.truckType}` : ''}${idleTypes.has(l.truckType ?? '') ? ' · matches an idle truck' : ''}${offer ? ` · ${rupees(l.amount!)}` : ''}`}
                  actions={
                    <>
                      {offer && (
                        <>
                          <Button size="sm" className="min-h-[36px] touch:min-h-[44px]" onClick={() => setAsking({ id: l.id, kind: 'accept' })}>
                            Accept
                          </Button>
                          <Button size="sm" variant="secondary" className="min-h-[36px] touch:min-h-[44px]" onClick={() => setAsking({ id: l.id, kind: 'pass' })}>
                            Pass
                          </Button>
                        </>
                      )}
                      <Link href={`/carrier/shipments/${l.id}`} className={rowBtn}>
                        {offer ? 'Open' : 'Open to quote'}
                      </Link>
                    </>
                  }
                  confirm={
                    asking?.id === l.id &&
                    (asking.kind === 'accept' ? (
                      <Confirm
                        text={`Accept ${l.number} at ${rupees(l.amount!)}? You commit to this load at the shipper's contract rate.`}
                        confirmLabel="Accept load"
                        busy={ctx.busy === l.id}
                        onCancel={() => setAsking(null)}
                        onConfirm={() =>
                          ctx
                            .act(l.id, () => api(`/carrier/loads/${l.id}/accept`, { method: 'POST' }), `${l.number} accepted.`)
                            .then(() => setAsking(null))
                        }
                      />
                    ) : (
                      <Confirm
                        text={`Pass on ${l.number}? It moves on to the shipper's next carrier.`}
                        confirmLabel="Pass"
                        busy={ctx.busy === l.id}
                        onCancel={() => setAsking(null)}
                        onConfirm={() =>
                          ctx
                            .act(l.id, () => api(`/carrier/loads/${l.id}/pass`, { method: 'POST', json: {} }), `Passed on ${l.number}.`)
                            .then(() => setAsking(null))
                        }
                      />
                    ))
                  }
                />
              );
            })}
          </List>
        );
      }}
    </Loaded>
  );
}

// ---------- Overdue invoices: remind the shipper ----------

interface OverdueRow {
  tripId: string;
  shipment: string;
  shipper: string;
  invoice: string;
  total: number;
  dueDate: string;
  remindedAt: string | null;
}

function OverdueItems({ ctx }: { ctx: Ctx }) {
  const res = useApi<{ invoices: OverdueRow[] }>('/carrier/insights/overdue-invoices');
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <Loaded res={res}>
      {(d) => {
        if (!d.invoices.length) return <Note>No invoice is past its due date right now.</Note>;
        return (
          <List label="Overdue invoices">
            {d.invoices.map((r) => {
              const recent = !!r.remindedAt && Date.now() - new Date(r.remindedAt).getTime() < 24 * 3600 * 1000;
              return (
                <ItemRow
                  key={r.tripId}
                  done={ctx.done.has(r.tripId)}
                  title={`${r.invoice} · ${rupees(r.total)}`}
                  sub={`${r.shipper} · ${r.shipment} · due ${prettyDate(r.dueDate)}${r.remindedAt ? ` · reminded ${ago(r.remindedAt)}` : ''}`}
                  actions={
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="min-h-[36px] touch:min-h-[44px]"
                        disabled={recent}
                        title={recent ? 'A reminder went out in the last 24 hours' : undefined}
                        onClick={() => setAsking(r.tripId)}
                      >
                        Remind shipper
                      </Button>
                      <Link href={`/carrier/shipments/${r.tripId}`} className={rowBtn}>
                        Open
                      </Link>
                    </>
                  }
                  confirm={
                    asking === r.tripId && (
                      <Confirm
                        text={`Send ${r.shipper} a payment reminder for invoice ${r.invoice}?`}
                        confirmLabel="Send reminder"
                        busy={ctx.busy === r.tripId}
                        onCancel={() => setAsking(null)}
                        onConfirm={() =>
                          ctx
                            .act(
                              r.tripId,
                              () => api(`/carrier/loads/${r.tripId}/invoice/remind`, { method: 'POST' }),
                              `Reminder sent to ${r.shipper}.`,
                            )
                            .then(() => setAsking(null))
                        }
                      />
                    )
                  }
                />
              );
            })}
          </List>
        );
      }}
    </Loaded>
  );
}

// ---------- Driver advances waiting: approve or reject (maker-checker stays on the server) ----------

function AdvanceItems({ ctx }: { ctx: Ctx }) {
  const res = useApi<{ items: CarrierApproval[] }>('/carrier/approvals');
  const [asking, setAsking] = useState<{ id: string; kind: 'approve' | 'reject' } | null>(null);
  return (
    <Loaded res={res}>
      {(d) => {
        const rows = d.items.filter((a) => a.kind === 'DRIVER_ADVANCE');
        if (!rows.length) return <Note>No driver advance is waiting for a decision.</Note>;
        return (
          <List label="Driver advances waiting">
            {rows.map((a) => {
              const own = !!a.ownRequest;
              const why = own ? 'You gave this advance, so the owner or accounts must approve it' : undefined;
              return (
                <ItemRow
                  key={a.id}
                  done={ctx.done.has(a.id)}
                  title={`${a.ref} · ${a.summary}`}
                  sub={`${a.reason}${a.amount != null ? ` · ${rupees(a.amount)}` : ''} · waiting ${ago(a.createdAt)}`}
                  actions={
                    <>
                      <Button size="sm" className="min-h-[36px] touch:min-h-[44px]" disabled={own} title={why} onClick={() => setAsking({ id: a.id, kind: 'approve' })}>
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="min-h-[36px] touch:min-h-[44px]"
                        disabled={own}
                        title={why}
                        onClick={() => setAsking({ id: a.id, kind: 'reject' })}
                      >
                        Reject
                      </Button>
                      {a.tripId && (
                        <Link href={`/carrier/shipments/${a.tripId}`} className={rowBtn}>
                          Open
                        </Link>
                      )}
                    </>
                  }
                  confirm={
                    asking?.id === a.id &&
                    (asking.kind === 'approve' ? (
                      <Confirm
                        text={`Approve ${a.amount != null ? rupees(a.amount) : 'this advance'} for ${a.driverName ?? 'the driver'}? It counts as paid.`}
                        confirmLabel="Approve and pay"
                        busy={ctx.busy === a.id}
                        onCancel={() => setAsking(null)}
                        onConfirm={() =>
                          ctx
                            .act(a.id, () => api(`/carrier/approvals/${a.id}/approve`, { method: 'POST' }), `${a.ref} approved. The advance now counts as paid.`)
                            .then(() => setAsking(null))
                        }
                      />
                    ) : (
                      <Confirm
                        text={`Reject the advance on ${a.ref}? It will not be paid.`}
                        confirmLabel="Reject"
                        busy={ctx.busy === a.id}
                        reason={{ label: 'Why are you rejecting it (required)' }}
                        onCancel={() => setAsking(null)}
                        onConfirm={(reason) =>
                          ctx
                            .act(a.id, () => api(`/carrier/approvals/${a.id}/reject`, { method: 'POST', json: { reason } }), `${a.ref} rejected.`)
                            .then(() => setAsking(null))
                        }
                      />
                    ))
                  }
                />
              );
            })}
          </List>
        );
      }}
    </Loaded>
  );
}

const pod: ActionStep = (p) => <PodItems ctx={p.ctx} />;
const truckDocs = (expired: boolean): ActionStep =>
  function TruckDocs(p) {
    return <TruckDocItems ctx={p.ctx} expired={expired} />;
  };
const licences: ActionStep = (p) => <LicenceItems ctx={p.ctx} />;
const requests: ActionStep = (p: ActionProps) => (
  <OpenRequests item={p.item} intel={p.intel as CarrierIntelligence | null} ctx={p.ctx} />
);
const overdue: ActionStep = (p) => <OverdueItems ctx={p.ctx} />;
const advances: ActionStep = (p) => <AdvanceItems ctx={p.ctx} />;

/**
 * Not covered, on purpose: SETTLEMENTS_OPEN (expenses and settling have no endpoint yet: addExpense and settle in
 * advance.service.ts are stubs), COMPLETION_LOW (the cause is cancelled trips, nothing to fix in place) and
 * ON_TIME_UP (a good-news insight). They keep the "Open" link of the drawer.
 */
export const carrierActions: ActionRegistry = {
  DELAYED_TRIPS: [trips],
  AT_RISK_TRIPS: [trips],
  ON_TIME_DROP: [lateTrips],
  PODS_PENDING: [pod],
  TRUCKS_BLOCKED: [truckDocs(true)],
  DOCS_EXPIRING: [truckDocs(false)],
  LICENCES_EXPIRING: [licences],
  IDLE_TRUCKS: [requests],
  UTILISATION_DROP: [requests],
  UTILISATION_UP: [requests],
  MISSED_OFFERS: [requests],
  OVERDUE_INVOICES: [overdue],
  ADVANCES_WAITING: [advances],
};
