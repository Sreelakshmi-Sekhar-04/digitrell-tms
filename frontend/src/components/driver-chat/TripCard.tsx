'use client';

import { useState } from 'react';
import { driverPage } from '@/lib/driver-api';
import type { DriverCopy } from '@/constants/driver.copy';
import type { DriverChatView, DriverPlace } from '@/types/driver-chat.types';
import { BigButton, Icon, Problem } from './parts';

/**
 * A page shown from a blob runs with this site's rights. This policy, first in the document, lets it show text,
 * styles and inline images only: no script, no request, no form.
 */
const LOCKED =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">';
const lockDown = (html: string) => html.replace(/^\s*(<!doctype[^>]*>)?/i, (start) => start + LOCKED);

/** Where to go and whom to call, and the LR. */
export function TripCard({ view, token, t }: { view: DriverChatView; token: string; t: DriverCopy }) {
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The LR shown inside the page, when the phone did not open a tab. */
  const [inline, setInline] = useState<string | null>(null);

  const openLr = async () => {
    setFailed(false);
    // Open the tab inside the tap: the browser blocks a tab opened after the wait.
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    setOpening(true);
    try {
      const html = lockDown(await driverPage(token, '/lr'));
      if (!tab) return setInline(html); // the chat stays open; the LR shows below
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      tab.location.href = url;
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
      {inline ? (
        <div className="mt-3 flex flex-col gap-3">
          {/* No allow-scripts: nothing in the LR can run, whatever it holds. */}
          <iframe
            sandbox=""
            srcDoc={inline}
            title={t.viewLr}
            className="h-[70vh] w-full rounded-btn border border-line-strong bg-white"
          />
          <BigButton onClick={() => setInline(null)}>{t.back}</BigButton>
        </div>
      ) : (
        <BigButton icon="paper" className="mt-3" onClick={openLr} disabled={opening} busyText={opening && t.loading}>
          {t.viewLr}
        </BigButton>
      )}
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
