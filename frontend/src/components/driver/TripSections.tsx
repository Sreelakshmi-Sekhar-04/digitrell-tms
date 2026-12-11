'use client';

import { useState } from 'react';
import type { DriverPlace, DriverTrip } from '@/types/driver.types';
import { ISSUE_STATUS_LABEL, POD_STATUS_LABEL } from '@/constants/driver.constants';
import { dateTimeIST } from '@/utils/date.utils';
import { openProtectedFile } from '@/utils/driver.utils';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { CallLink, Detail, Section } from '@/components/portal/PortalBits';
import { prettyPhone } from '@/utils/format.utils';

const list = 'flex flex-col gap-3';

function Place({ p }: { p: DriverPlace | null }) {
  if (!p) return <p className="text-sm text-ink-muted">Not set.</p>;
  return (
    <>
      <p className="text-[15px] font-semibold">{p.name}</p>
      <p className="text-sm text-ink-soft">{[p.line1, p.city].filter(Boolean).join(', ')}</p>
      <dl className="mt-3 flex flex-col gap-3">
        <Detail label="Contact">
          {p.contactName ?? '—'}
          {p.contactPhone && (
            <>
              {' · '}
              <CallLink phone={p.contactPhone} label={prettyPhone(p.contactPhone)} />
            </>
          )}
        </Detail>
        {p.hours && <Detail label="Open hours">{p.hours}</Detail>}
      </dl>
    </>
  );
}

/** Read-only detail sections of a trip. No money fields exist in the driver API, so none are shown. */
export function TripSections({ trip: t }: { trip: DriverTrip }) {
  const toast = useToast();
  const [opening, setOpening] = useState('');
  const open = async (path: string) => {
    setOpening(path);
    try {
      await openProtectedFile(path);
    } catch (e) {
      toast({ tone: 'error', title: (e as Error).message });
    } finally {
      setOpening('');
    }
  };
  return (
    <>
      <Section title="Pickup">
        <Place p={t.pickup} />
        <dl className="mt-3">
          <Detail label="Report at">
            {t.reportingAt ? dateTimeIST(t.reportingAt) : t.pickupDate ? dateTimeIST(t.pickupDate) : null}
          </Detail>
        </dl>
      </Section>
      <Section title="Delivery">
        <Place p={t.drop} />
        <dl className="mt-3 flex flex-col gap-3">
          {t.eta && <Detail label="Expected arrival">{dateTimeIST(t.eta)}</Detail>}
          {t.consignee && (
            <>
              <Detail label="Consignee">{t.consignee.name}</Detail>
              <Detail label="Consignee contact">
                {t.consignee.contactName ?? '—'}
                {t.consignee.phone && (
                  <>
                    {' · '}
                    <CallLink phone={t.consignee.phone} label={prettyPhone(t.consignee.phone)} />
                  </>
                )}
              </Detail>
              {t.consignee.deliveryNotes && <Detail label="Delivery notes">{t.consignee.deliveryNotes}</Detail>}
            </>
          )}
          {t.deliveryOrderNo && <Detail label="Delivery order no.">{t.deliveryOrderNo}</Detail>}
        </dl>
      </Section>
      <Section title="Vehicle">
        <dl className={list}>
          <Detail label="Truck number">{t.vehicle.number}</Detail>
          <Detail label="Type">{[t.vehicle.truckType, t.vehicle.bodyType].filter(Boolean).join(' · ') || null}</Detail>
          <Detail label="LR number">{t.lrNumber}</Detail>
        </dl>
      </Section>
      <Section title="Cargo">
        <dl className={list}>
          <Detail label="Material">{t.cargo.summary}</Detail>
          {t.cargo.weightKg != null && <Detail label="Weight">{t.cargo.weightKg} kg</Detail>}
          {t.cargo.oversized && <Detail label="Note">Oversized load. Take care at loading.</Detail>}
        </dl>
        {t.cargo.lines.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1 text-sm">
            {t.cargo.lines.map((l, i) => (
              <li key={i}>
                {l.name} – {l.qty} {l.unit}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {t.pod.uploaded && (
        <Section title="Proof of delivery">
          <p className="text-[15px] font-semibold" data-testid="pod-status">
            {t.pod.status ? (POD_STATUS_LABEL[t.pod.status] ?? t.pod.status) : 'Uploaded'}
          </p>
          {t.pod.status === 'REJECTED' && (
            <p className="mt-1 text-sm text-tone-danger">
              Rejected{t.pod.rejectReason ? `: ${t.pod.rejectReason}` : ''}. Upload a new copy from the step above.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {t.pod.pages.map((p, i) => (
              <Button
                key={p.id}
                variant="secondary"
                size="sm"
                loading={opening === p.id}
                onClick={() => open(`/driver/trips/${t.id}/pod/pages/${p.id}`)}
              >
                View page {i + 1}
              </Button>
            ))}
          </div>
        </Section>
      )}
      {t.instructions && (
        <Section title="Instructions">
          <p className="whitespace-pre-line text-[15px]">{t.instructions}</p>
        </Section>
      )}
      <Section title="Timeline">
        {t.timeline.length === 0 ? (
          <p className="text-sm text-ink-muted">Nothing recorded yet.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {t.timeline.map((e, i) => (
              <li key={i} className="border-l-2 border-line pl-3">
                <p className="text-[15px] font-semibold">{e.label}</p>
                <p className="text-xs text-ink-muted">
                  {dateTimeIST(e.at)}
                  {e.location ? ` · ${e.location}` : ''}
                </p>
                {e.detail && <p className="text-sm text-ink-soft">{e.detail}</p>}
                {e.remarks && <p className="text-sm text-ink-soft">Note: {e.remarks}</p>}
                {e.photo && (
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={opening === e.photo.id}
                    onClick={() => open(`/driver/trips/${t.id}/files/${e.photo!.id}`)}
                  >
                    View photo
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
      </Section>
      <Section title="My reported problems">
        {t.issues.length === 0 ? (
          <p className="text-sm text-ink-muted">You have not reported any problem on this trip.</p>
        ) : (
          <ul className={list}>
            {t.issues.map((x) => (
              <li key={x.id} className="rounded-lg border border-line p-3">
                <p className="text-[15px] font-semibold">
                  {x.label}{' '}
                  <span className="font-normal text-ink-muted">· {ISSUE_STATUS_LABEL[x.status] ?? x.status}</span>
                </p>
                <p className="text-sm text-ink-soft">{x.description}</p>
                <p className="text-xs text-ink-muted">
                  {dateTimeIST(x.at)}
                  {x.location ? ` · ${x.location}` : ''}
                </p>
                {x.photos.map((p) => (
                  <Button
                    key={p.id}
                    variant="ghost"
                    size="sm"
                    loading={opening === p.id}
                    onClick={() => open(`/driver/trips/${t.id}/files/${p.id}`)}
                  >
                    View photo {p.fileName}
                  </Button>
                ))}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
