'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Section, Detail, CallLink } from '@/components/portal/PortalBits';
import { useToast } from '@/components/ui/Toast';
import { dateTimeIST, ago } from '@/utils/date.utils';
import { openProtectedFile, qty } from '@/utils/consignee.utils';
import type { ConsigneeShipment } from '@/types/consignee.types';

export function DeliverySection({ s }: { s: ConsigneeShipment }) {
  return (
    <Section title="Delivery">
      {s.delay && (
        <p role="status" className="mb-3 rounded-lg bg-tone-danger-bg px-3 py-2 text-sm font-semibold text-tone-danger">
          Delayed on the road since {dateTimeIST(s.delay.since)} ({ago(s.delay.since)} ago).
        </p>
      )}
      <dl className="grid gap-3 sm:grid-cols-2">
        <Detail label="From">{s.origin ? `${s.origin.name}, ${s.origin.city}` : null}</Detail>
        <Detail label="To">
          {s.destination &&
            `${s.destination.name}, ${[s.destination.line1, s.destination.city].filter(Boolean).join(', ')}`}
        </Detail>
        <Detail label="Expected">{s.expectedAt ? dateTimeIST(s.expectedAt) : 'Not set yet'}</Detail>
        <Detail label="Reporting time">{s.reportingAt ? dateTimeIST(s.reportingAt) : null}</Detail>
        {s.lastLocation && (
          <Detail label="Last known location">
            {s.lastLocation}
            {s.lastUpdateAt && (
              <span className="block text-xs text-ink-muted">Updated {dateTimeIST(s.lastUpdateAt)}</span>
            )}
          </Detail>
        )}
        <Detail label="Delivery order">{s.deliveryOrderNo}</Detail>
        <Detail label="Shipper">{s.shipper}</Detail>
        <Detail label="Carrier">{s.carrier}</Detail>
        {s.deliveryInstructions && <Detail label="Your delivery instructions">{s.deliveryInstructions}</Detail>}
        {s.driverDelivery && (
          <Detail label="Driver marked delivered">
            {dateTimeIST(s.driverDelivery.at)}
            <span className="block text-xs text-ink-muted">
              Driver count: {qty(s.driverDelivery.goodQty)} good, {qty(s.driverDelivery.damagedQty)} damaged. Your own
              confirmation is separate.
            </span>
          </Detail>
        )}
      </dl>
    </Section>
  );
}

export function CargoSection({ s }: { s: ConsigneeShipment }) {
  const c = s.cargo;
  return (
    <Section title="Cargo">
      {c.lines.length ? (
        <ul className="divide-y divide-line text-[15px]">
          {c.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 py-2">
              <span className="min-w-0 break-words">{l.name}</span>
              <span className="shrink-0 font-semibold">
                {l.qty} {l.unit ?? ''}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">{c.summary ?? 'No cargo lines listed.'}</p>
      )}
      <p className="mt-3 text-sm text-ink-soft">
        Total {c.totalPackages} units{c.weightKg ? ` · ${c.weightKg} kg` : ''}
      </p>
    </Section>
  );
}

export function DriverSection({ s }: { s: ConsigneeShipment }) {
  if (!s.driver && !s.vehicle) return null;
  return (
    <Section title="Driver and vehicle">
      <dl className="grid gap-3 sm:grid-cols-2">
        {s.driver && <Detail label="Driver">{s.driver.name}</Detail>}
        {s.driver && (
          <Detail label="Driver phone">
            <CallLink phone={s.driver.phone} />
          </Detail>
        )}
        {s.vehicle && <Detail label="Truck number">{s.vehicle.number}</Detail>}
        {s.vehicle?.truckType && <Detail label="Truck type">{s.vehicle.truckType}</Detail>}
      </dl>
    </Section>
  );
}

export function DocumentsSection({ s }: { s: ConsigneeShipment }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const open = async (key: string, path: string) => {
    setBusy(key);
    const err = await openProtectedFile(path);
    setBusy(null);
    if (err) toast({ tone: 'error', title: err });
  };
  const d = s.documents;
  return (
    <Section title="Documents">
      <dl className="mb-3">
        <Detail label="LR number">{d.lrNumber}</Detail>
      </dl>
      {!d.podAvailable && !d.files.length ? (
        <p className="text-sm text-ink-muted">No documents or photos yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {d.podAvailable && (
            <li>
              <Button
                variant="secondary"
                loading={busy === 'pod'}
                onClick={() => open('pod', `/consignee/shipments/${s.id}/pod/photo`)}
              >
                View proof of delivery
              </Button>
            </li>
          )}
          {d.files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-all text-sm">
                {f.fileName} <span className="text-xs text-ink-muted">· {dateTimeIST(f.at)}</span>
              </span>
              <Button
                variant="secondary"
                size="sm"
                loading={busy === f.id}
                aria-label={`View ${f.fileName}`}
                onClick={() => open(f.id, `/consignee/shipments/${s.id}/files/${f.id}`)}
              >
                View
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function TimelineSection({ s }: { s: ConsigneeShipment }) {
  return (
    <Section title="Timeline">
      {!s.timeline.length ? (
        <p className="text-sm text-ink-muted">Updates will appear here as the shipment moves.</p>
      ) : (
        <ol className="flex flex-col gap-3 border-l-2 border-line pl-4">
          {[...s.timeline].reverse().map((t, i) => (
            <li key={i}>
              <p className="text-[15px] font-semibold">{t.label}</p>
              <p className="text-xs text-ink-muted">
                {dateTimeIST(t.at)}
                {t.location && ` · ${t.location}`}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

export function ReceiptSummary({ s }: { s: ConsigneeShipment }) {
  const r = s.receiptDetail;
  if (!r) return null;
  return (
    <div>
      <Chip tone={r.outcome === 'REJECTED' ? 'danger' : r.outcome === 'ACCEPTED' ? 'success' : 'action'}>
        {r.label}
      </Chip>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        <Detail label="Received at">{dateTimeIST(r.receivedAt)}</Detail>
        <Detail label="Recorded">{dateTimeIST(r.confirmedAt)}</Detail>
        {r.expectedQty != null && <Detail label="Units sent">{r.expectedQty}</Detail>}
        {r.outcome !== 'REJECTED' && <Detail label="Units received">{qty(r.receivedQty)}</Detail>}
        {r.differenceQty ? <Detail label="Difference">{r.differenceQty}</Detail> : null}
        {r.shortQty ? <Detail label="Units short">{r.shortQty}</Detail> : null}
        {r.damagedQty ? <Detail label="Units damaged">{r.damagedQty}</Detail> : null}
        {r.wrongQty ? <Detail label="Wrong goods">{r.wrongQty}</Detail> : null}
        {r.receiverName && <Detail label="Received by">{[r.receiverName, r.receiverContact].filter(Boolean).join(' · ')}</Detail>}
        {r.discrepancyStatus && <Detail label="Issue status">{r.discrepancyStatus === 'OPEN' ? 'Open with the shipper' : 'Resolved'}</Detail>}
        {r.remarks && <Detail label="Remarks">{r.remarks}</Detail>}
        {r.rejectReason && <Detail label="Reason for rejecting">{r.rejectReason}</Detail>}
      </dl>
    </div>
  );
}
