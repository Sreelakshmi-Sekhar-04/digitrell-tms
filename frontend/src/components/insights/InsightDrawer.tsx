'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { TargetLink } from '@/components/dashboard/AiInsightParts';
import { rupees } from '@/utils/format.utils';
import type { CarrierIntelligence, InsightItem, ShipperIntelligence } from '@/types/intelligence.types';
import { carrierActions } from './carrierActions';
import { shipperActions } from './shipperActions';
import type { Ctx } from './insightActionKit';
import { StatusChip, severityOf, when } from './InsightFeedParts';
import { impactOf } from './insightImpact';

// ---------- The drawer ----------

const PILL = {
  danger: 'bg-tone-danger-bg text-tone-danger',
  action: 'bg-tone-action-bg text-tone-action',
  success: 'bg-tone-success-bg text-tone-success',
  neutral: 'bg-tone-neutral-bg text-tone-neutral',
} as const;

const fmtUnit = (n: number, unit: 'count' | 'pct' | 'rupees' | 'hours') =>
  unit === 'pct' ? `${n}%` : unit === 'rupees' ? rupees(n) : unit === 'hours' ? `${n} h` : String(n);

/** The shipments behind a trip insight, from the intelligence data the page already loaded. */
function evidenceTrips(item: InsightItem, intel: ShipperIntelligence | CarrierIntelligence | null, side: 'shipper' | 'carrier') {
  if (!intel) return [];
  if (side === 'shipper') {
    const all = (intel as ShipperIntelligence).operational.attentionTrips;
    if (item.code === 'LANE_ON_TIME_LOW') return all.filter((t) => t.lane === item.entityKey);
    if (!['DELAYED_SHIPMENTS', 'AT_RISK_SHIPMENTS', 'PICKUP_LATE'].includes(item.code)) return [];
    return (intel as ShipperIntelligence).operational.attentionTrips.filter(
      (t) => item.code === 'PICKUP_LATE' || (item.code === 'DELAYED_SHIPMENTS' ? t.health === 'delayed' : t.health === 'at-risk'),
    );
  }
  return (intel as CarrierIntelligence).operational.attentionTrips.filter((t) =>
    item.code === 'DELAYED_TRIPS' ? t.health === 'delayed' : item.code === 'AT_RISK_TRIPS' ? t.health === 'at-risk' : false,
  );
}

const Num = ({ n, tone, children }: { n: number; tone: 'danger' | 'action' | 'success'; children: ReactNode }) => (
  <h3 className="mb-1.5 flex items-center text-2xs font-semibold uppercase tracking-[.06em] text-ink-muted">
    <span
      aria-hidden="true"
      className={`mr-1.5 inline-flex h-[18px] w-[18px] items-center justify-center rounded-full text-2xs text-white ${
        tone === 'danger' ? 'bg-tone-danger' : tone === 'action' ? 'bg-tone-action' : 'bg-tone-success'
      }`}
    >
      {n}
    </span>
    {children}
  </h3>
);

export function InsightDrawer({
  item,
  side,
  intel,
  targetHref,
  onClose,
  onChanged,
  onAcknowledge,
  ackBusy,
  position,
  onStep,
}: {
  item: InsightItem | null;
  side: 'shipper' | 'carrier';
  intel: ShipperIntelligence | CarrierIntelligence | null;
  targetHref: Record<string, string>;
  onClose: () => void;
  /** Reload the feed and KPIs after a change. */
  onChanged: () => void;
  onAcknowledge: (id: string) => Promise<void>;
  ackBusy: boolean;
  /** "Insight N of M" within the list the caller is showing; omit to hide the counter. */
  position?: { index: number; total: number } | null;
  /** Previous (-1) or next (1) insight in that list; omit to hide the arrows. */
  onStep?: (dir: -1 | 1) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [doneKeys, setDoneKeys] = useState<ReadonlySet<string>>(new Set());

  const open = !!item;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const ctx: Ctx = {
    busy,
    done: doneKeys,
    act: async (key, fn, ok) => {
      setBusy(key);
      try {
        await fn();
        setDoneKeys((s) => new Set(s).add(key));
        toast({ tone: 'success', title: ok });
        onChanged();
        window.dispatchEvent(new Event('dtms:approvals-changed'));
      } catch (err) {
        toast({
          tone: 'error',
          title: err instanceof ApiError ? err.body.message : 'That did not work. Please try again.',
        });
        throw err;
      } finally {
        setBusy(null);
      }
    },
  };
  // A failed action keeps its confirm step open; the toast already told the person why.
  const safe: Ctx = { ...ctx, act: (k, f, o) => ctx.act(k, f, o).catch(() => undefined) };

  if (!item) return null;
  const sev = severityOf(item);
  const canAck = item.status !== 'ACKNOWLEDGED' && item.status !== 'RESOLVED';

  // Action steps for this insight code, from the registry of its side. Carrier codes are added in carrierActions.tsx.
  const steps = (side === 'shipper' ? shipperActions : carrierActions)[item.code] ?? [];

  const trips = evidenceTrips(item, intel, side);
  // The other side's reason: the carrier's on the shipper side, the shipper's on the carrier side.
  const reasonOf = (t: (typeof trips)[number]) => (side === 'shipper' ? t.carrierReason : t.shipperReason);
  const partyOf = (t: (typeof trips)[number]) => (side === 'shipper' ? t.carrier : t.shipper);
  const reported = trips.filter((t) => reasonOf(t));
  const hasWhy = !!item.rootCause || reported.length > 0;
  const cmp = item.comparison;
  const source = [
    item.sampleSize ? `Based on ${item.sampleSize}` : null,
    item.period,
    cmp ? `${cmp.label} was ${fmtUnit(cmp.previous, cmp.unit)} before` : null,
    `detected ${when(item.lastDetectedAt)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const targetLabelled = item.target !== 'none' && !!targetHref[item.target];

  const navBtn =
    'flex h-8 w-8 items-center justify-center rounded-[7px] border border-line bg-surface text-ink-muted hover:bg-brand-soft disabled:opacity-40';

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-[rgba(23,33,43,.35)]" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="insight-title"
        className="relative flex h-full w-full max-w-[560px] flex-col bg-surface shadow-float sm:rounded-l-2xl"
      >
        <div className="border-b border-line px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex h-5 items-center rounded-full px-2 text-2xs font-bold ${PILL[sev.tone === 'danger' ? 'danger' : sev.tone === 'action' ? 'action' : sev.tone === 'success' ? 'success' : 'neutral']}`}>
                {sev.label}
              </span>
              {item.status !== 'NEW' && <StatusChip status={item.status} />}
              {position && (
                <span className="text-xs text-ink-muted">
                  Insight {position.index + 1} of {position.total}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {onStep && position && (
                <>
                  <button type="button" className={navBtn} onClick={() => onStep(-1)} aria-label="Previous insight" disabled={position.total < 2}>
                    ‹
                  </button>
                  <button type="button" className={navBtn} onClick={() => onStep(1)} aria-label="Next insight" disabled={position.total < 2}>
                    ›
                  </button>
                </>
              )}
              <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-[7px] text-xl text-ink-muted hover:bg-brand-tint">
                ×
              </button>
            </div>
          </div>
          <h2 id="insight-title" className="mb-1 mt-2.5 text-lg font-bold leading-snug">
            {item.title}
          </h2>
          <p className="text-xs text-ink-muted">{source}</p>
        </div>

        <div className="flex-1 overflow-y-auto px-5 pb-5 pt-1">
          <section className="mt-4">
            <Num n={1} tone="danger">
              The problem
            </Num>
            <p className="text-base leading-relaxed text-ink-soft">{item.whatHappened}</p>
            {item.whyItMatters && <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{item.whyItMatters}</p>}

            {(trips.length > 0 || item.facts.length > 0) && (
              <div className="mt-2 overflow-x-auto rounded-btn border border-line">
                {trips.length > 0 ? (
                  <table className="w-full border-collapse text-xs">
                    <caption className="sr-only">Affected shipments</caption>
                    <thead className="max-sm:sr-only">
                      <tr className="bg-brand-soft text-left text-2xs text-ink-muted">
                        {['Shipment', 'Lane', side === 'shipper' ? 'Carrier' : 'Shipper', 'Late by', ...(reported.length ? [side === 'shipper' ? "Carrier's reason" : "Shipper's reason"] : [])].map((h) => (
                          <th key={h} scope="col" className="px-2.5 py-1.5 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {trips.map((t) => {
                        const bad = t.health === 'delayed';
                        return (
                          <tr key={t.tripId} className={`border-t border-line-faint max-sm:flex max-sm:flex-wrap max-sm:gap-x-2 max-sm:px-2.5 max-sm:py-2 ${bad ? 'bg-tone-danger-bg' : ''}`}>
                            <td className={`whitespace-nowrap px-2.5 py-1.5 max-sm:p-0 max-sm:font-semibold ${bad ? 'font-bold' : ''}`}>{t.shipment}</td>
                            <td className="px-2.5 py-1.5 max-sm:p-0">{t.lane}</td>
                            <td className="px-2.5 py-1.5 max-sm:w-full max-sm:p-0">{partyOf(t) ?? (side === 'shipper' ? 'No carrier yet' : '—')}</td>
                            <td data-label="Late by" className={`px-2.5 py-1.5 ${t.hoursLate == null ? 'max-sm:hidden' : ''} max-sm:p-0 max-sm:text-ink-muted max-sm:before:mr-1 max-sm:before:content-[attr(data-label)]`}>{t.hoursLate != null ? `${t.hoursLate} h` : '—'}</td>
                            {reported.length > 0 && <td className={`px-2.5 py-1.5 max-sm:w-full max-sm:p-0 ${reasonOf(t) ? '' : 'max-sm:hidden'}`}>{reasonOf(t)?.text ?? '—'}</td>}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full border-collapse text-xs">
                    <caption className="sr-only">Figures behind this insight</caption>
                    <thead>
                      <tr className="bg-brand-soft text-left text-2xs text-ink-muted">
                        <th scope="col" className="px-2.5 py-1.5 font-semibold">
                          Figure
                        </th>
                        <th scope="col" className="px-2.5 py-1.5 font-semibold">
                          Value
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {item.facts.map((f) => (
                        <tr key={f.label} className="border-t border-line-faint">
                          <td className="px-2.5 py-1.5">{f.label}</td>
                          <td className="px-2.5 py-1.5 font-semibold">{f.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            <div className="mt-2 flex flex-wrap gap-2">
              <span className="rounded-btn border border-line bg-canvas px-2.5 py-1.5 text-xs">
                <b className="block text-lg">{item.metric.value}</b>
                {item.metric.label}
              </span>
              {cmp && (
                <span className="rounded-btn border border-line bg-canvas px-2.5 py-1.5 text-xs">
                  <b className="block text-lg">{fmtUnit(cmp.current, cmp.unit)}</b>
                  {cmp.label} (was {fmtUnit(cmp.previous, cmp.unit)})
                </span>
              )}
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              <span className="font-semibold text-ink-soft">If nothing is done:</span> {impactOf(item)}
            </p>
          </section>

          {hasWhy && (
            <section className="mt-4">
              <Num n={2} tone="action">
                Why it&apos;s happening
              </Num>
              {item.rootCause && <p className="text-base leading-relaxed text-ink-soft">{item.rootCause}</p>}
              {reported.length > 0 && (
                <ul className="mt-2 flex list-none flex-col gap-1.5 p-0">
                  {reported.map((t) => (
                    <li key={t.tripId} className="rounded-btn border border-line bg-brand-soft px-3 py-2 text-sm">
                      <span className="text-xs font-semibold text-ink-muted">
                        Reported by {partyOf(t) ?? (side === 'shipper' ? 'the carrier' : 'the shipper')} · {t.shipment}
                      </span>
                      <p className="text-ink-soft">&ldquo;{reasonOf(t)!.text}&rdquo;</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="mt-4">
            <Num n={hasWhy ? 3 : 2} tone="success">
              Recommended fix
            </Num>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-line px-3 py-2.5">
                <span aria-hidden="true" className="h-[22px] w-[22px] shrink-0 rounded-full border-2 border-line-strong" />
                <div className="min-w-0 flex-1 basis-[200px]">
                  <p className="text-sm font-semibold">
                    Recommended next step
                    <span className="ml-1.5 rounded-full bg-tone-billing-bg px-1.5 py-px align-[1px] text-2xs font-bold text-tone-billing">
                      {item.aiWritten ? 'AI recommends' : 'Recommended'}
                    </span>
                  </p>
                  <p className="text-xs leading-snug text-ink-muted">{item.recommendation}</p>
                </div>
                {targetLabelled && (
                  <TargetLink
                    target={item.target}
                    label="Open"
                    targetHref={targetHref}
                    className="!min-h-[36px] touch:min-h-[44px] !rounded-btn !px-3 !text-sm"
                  />
                )}
              </div>
              {steps.map((Step, n) => (
                <Step key={n} item={item} intel={intel} ctx={safe} />
              ))}
            </div>
          </section>
        </div>

        {/* Snooze, "Not useful" and "Mark as resolved" are left out: the backend has no endpoint for them yet. */}
        <div className="flex flex-wrap items-center gap-2.5 border-t border-line bg-surface px-5 py-3">
          <span className="mr-auto" />
          {canAck && (
            <Button variant="secondary" loading={ackBusy} onClick={() => onAcknowledge(item.id)}>
              Acknowledge
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
