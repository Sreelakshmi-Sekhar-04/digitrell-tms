'use client';

import { useState } from 'react';
import { driverFile } from '@/lib/driver-api';
import type { DriverCopy } from '@/constants/driver.copy';
import type { DriverChatView, DriverPlace } from '@/types/driver-chat.types';
import { BigButton, Icon, Problem } from './parts';

/** Where to go and whom to call, and the LR. */
export function TripCard({ view, token, t }: { view: DriverChatView; token: string; t: DriverCopy }) {
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);

  const openLr = async () => {
    setFailed(false);
    // Open the tab inside the tap: the browser blocks a tab opened after the wait.
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    setOpening(true);
    try {
      const url = URL.createObjectURL(await driverFile(token, '/lr'));
      if (tab) tab.location.href = url;
      else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      tab?.close();
      setFailed(true);
    } finally {
      setOpening(false);
    }
  };

  const facts = [
    view.truckNumber && `${t.truck}: ${view.truckNumber}`,
    view.material && `${t.goods}: ${view.material}`,
  ];
  return (
    <section className="rounded-2xl rounded-tl-md border border-line-strong bg-white p-4">
      <p className="text-xl font-bold tabular">{view.number}</p>
      <p className="text-base text-ink-soft [overflow-wrap:anywhere]">{facts.filter(Boolean).join(' · ')}</p>
      {view.pickup && <Place label={t.pickup} place={view.pickup} t={t} />}
      {view.drop && <Place label={t.drop} place={view.drop} t={t} />}
      {failed && (
        <div className="mt-3">
          <Problem>{t.lrFailed}</Problem>
        </div>
      )}
      <BigButton icon="paper" className="mt-3" onClick={openLr} disabled={opening} busyText={opening && t.loading}>
        {t.viewLr}
      </BigButton>
    </section>
  );
}

function Place({ label, place, t }: { label: string; place: DriverPlace; t: DriverCopy }) {
  return (
    <div className="mt-3 flex items-center gap-3 border-t border-line pt-3">
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p className="text-base font-bold text-brand-dark">{label}</p>
        <p className="text-lg font-bold leading-snug">{place.name}</p>
        <p className="text-base leading-snug text-ink-soft">
          {place.line1}, {place.city}
        </p>
      </div>
      {place.contactPhone && (
        <a
          href={`tel:${place.contactPhone.replace(/[^\d+]/g, '')}`}
          aria-label={`${t.call}: ${place.contactName ?? place.name}`}
          className="flex min-h-[60px] w-[84px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-card border-2 border-brand-dark bg-brand-tint px-1 py-1.5 text-center text-sm font-bold leading-tight text-brand-dark [overflow-wrap:anywhere]"
        >
          <Icon name="phone" />
          {t.call}
        </a>
      )}
    </div>
  );
}
