'use client';

import { type ReactNode } from 'react';
import { Card } from '@/components/ui/Card';
import { buttonClasses } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { TripStatusChip } from '@/components/ui/Chip';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { mapLink, telHref, weightText } from '@/utils/driver.utils';
import type { DriverPlace, DriverTrip } from '@/types/driver.types';

const LINK = buttonClasses('secondary', 'md', 'min-h-[36px] flex-1 touch:min-h-[48px] sm:flex-none');

function Place({ title, place, id }: { title: string; place: DriverPlace; id: string }) {
  const tel = telHref(place.contactPhone);
  const map = mapLink(place);
  return (
    <Card className="p-3" data-testid={id}>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">{title}</h2>
      <p className="mt-1 break-words text-base font-semibold">{place.name || place.city || '—'}</p>
      {place.address && <p className="break-words text-sm text-ink-soft">{place.address}</p>}
      {place.city && <p className="text-sm text-ink-muted">{place.city}</p>}
      {place.hours && <p className="mt-1 text-xs text-ink-muted">Open {place.hours}</p>}
      {place.contactName && <p className="mt-1 text-sm">{place.contactName}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {tel && (
          <a href={tel} className={LINK} aria-label={`Call ${place.contactName || title} at ${place.contactPhone}`}>
            <Icon name="phone" size={15} />
            Call {place.contactPhone}
          </a>
        )}
        {map && (
          <a href={map} target="_blank" rel="noopener noreferrer" className={LINK} aria-label={`Open ${title.toLowerCase()} in maps`}>
            <Icon name="pin" size={15} />
            Open in maps
          </a>
        )}
      </div>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  if (children == null || children === '') return null;
  return (
    <div className="flex justify-between gap-3 border-b border-line-faint py-2 last:border-0">
      <dt className="shrink-0 text-sm text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right text-sm font-semibold">{children}</dd>
    </div>
  );
}

/** Which trip this is: number, status and lane. */
export function TripHeader({ trip: t }: { trip: DriverTrip }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h1 data-testid="trip-number" className="text-2xl font-[650]">
          {t.number}
        </h1>
        <TripStatusChip status={t.status} />
      </div>
      <p className="text-base font-semibold">
        {t.pickup.city ?? '—'} <span aria-hidden="true" className="text-brand">→</span>
        <span className="sr-only">to</span> {t.drop.city ?? '—'}
      </p>
      {t.oversized && <p className="text-sm font-semibold text-attention">Oversized load</p>}
    </div>
  );
}

/** Everything the driver needs on the road. The API sends no money and no other party's details. */
export function TripDetail({ trip: t }: { trip: DriverTrip }) {
  const recv = telHref(t.receiverContact);
  const material = t.materials.length
    ? t.materials.map((m) => [m.name, m.quantity != null ? `${m.quantity}${m.unit ? ' ' + m.unit : ''}` : ''].filter(Boolean).join(' ')).join(', ')
    : t.material;
  return (
    <div className="flex flex-col gap-3">
      <Place title="Pickup" place={t.pickup} id="place-pickup" />
      <Place title="Drop" place={t.drop} id="place-drop" />
      <Card className="px-3">
        <dl>
          <Row label="Pickup date">{t.pickupDate ? dateShort(t.pickupDate) : null}</Row>
          <Row label="Report at">{t.reportingAt ? dateTimeIST(t.reportingAt) : null}</Row>
          <Row label="Deliver by">{t.expectedDeliveryAt ? dateTimeIST(t.expectedDeliveryAt) : null}</Row>
          <Row label="Reported arrival">{t.eta ? dateTimeIST(t.eta) : null}</Row>
          <Row label="Material">{material}</Row>
          <Row label="Weight">{weightText(t.weightKg)}</Row>
          <Row label="Truck">{t.truckNumber}</Row>
          <Row label="LR number">{t.lrNumber}</Row>
          <Row label="E-way bill">{t.ewayBillNumber}</Row>
          <Row label="Receiver">
            {t.receiverContact &&
              (recv ? (
                <a href={recv} className="text-brand-dark underline">
                  {t.receiverContact}
                </a>
              ) : (
                t.receiverContact
              ))}
          </Row>
        </dl>
      </Card>
    </div>
  );
}
