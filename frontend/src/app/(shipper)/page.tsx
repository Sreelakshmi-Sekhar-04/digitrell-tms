'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { istGreeting } from '@/utils/date.utils';
import type { HomeData, HomeDecision } from '@/types/dashboard.types';
import { useToast } from '@/components/ui/Toast';
import { SetupSteps } from '@/components/dashboard/SetupSteps';
import { Glyph } from '@/components/dashboard/Glyph';
import { HomeKpis, KpiGrid } from '@/components/dashboard/HomeKpis';
import { HomeDecisions } from '@/components/dashboard/HomeDecisions';
import { ExceptionsCard } from '@/components/dashboard/ExceptionsCard';
import { AiInsightsRail } from '@/components/dashboard/AiInsightsRail';
import { SectionError, SectionSkeleton } from '@/components/dashboard/HomeParts';
import { Skeleton } from '@/components/ui/Card';

/** Today as "Tue, 8 Dec" in India time. */
const todayLabel = () =>
  new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/**
 * Daily operations Home: "What needs my attention today?" One call to GET /insights/home; a section the server
 * could not build comes back null with an entry in `errors`, and shows its own retry card.
 */
export default function HomePage() {
  const { user } = useAuth();
  const toast = useToast();
  const res = useApi<HomeData>('/insights/home');
  const [busy, setBusy] = useState<string | null>(null);
  const d = res.data;
  const first = user?.name.split(' ')[0] ?? '';
  const limit = user?.approvalLimit ?? null;
  const failed = (k: keyof HomeData['errors']) => !!res.error || !!d?.errors[k];
  const loading = res.loading && !d;

  const approve = async (a: HomeDecision) => {
    setBusy(a.approvalId);
    try {
      await api(`/approvals/${a.approvalId}/approve`, { method: 'POST' });
      toast({
        tone: 'success',
        title:
          a.group === 'CLAIM'
            ? `Claim ${a.ref} approved and sent to the carrier.`
            : a.group === 'AWARD'
              ? `${a.ref} awarded.`
              : a.group === 'PAYMENT'
                ? `Invoice ${a.ref} approved.`
                : `${a.ref}: fix approved.`,
      });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof ApiError ? err.body.message : 'Could not approve.' });
    } finally {
      setBusy(null);
      res.reload();
      window.dispatchEvent(new Event('dtms:approvals-changed'));
    }
  };

  const overview = "Here's your logistics overview for today.";
  const count = d?.decisions?.count ?? 0;
  const subtitle = !d
    ? overview
    : d.firstTime
      ? `Welcome${user?.companyName ? `, ${user.companyName}` : ''}. Finish setup, then book a shipment.`
      : !d.decisions
        ? overview
        : count
          ? `${overview} ${count} decision${count === 1 ? ' is' : 's are'} waiting for you.`
          : `${overview} Nothing needs you right now.`;

  const decisions = loading ? (
    <SectionSkeleton title="Needs your decision" lines={4} />
  ) : failed('decisions') || !d?.decisions ? (
    <SectionError title="Needs your decision" onRetry={res.reload} />
  ) : (
    <HomeDecisions data={d.decisions} role={user?.role} limit={limit} busy={busy} onApprove={approve} />
  );

  const firstTime = !!d?.firstTime;

  return (
    <div
      className={`grid grid-cols-1 gap-x-4 gap-y-4 ${firstTime ? 'xl:grid-cols-[minmax(0,1fr)_auto]' : 'xl:grid-cols-[minmax(0,1fr)_360px]'}`}
    >
      <div>
        <h1 className="text-[28px] font-bold leading-tight">
          Good {istGreeting()}, {first}
        </h1>
        <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5 xl:w-max xl:flex-nowrap xl:justify-end xl:self-end xl:justify-self-end">
        <span className="mr-1 text-sm text-ink-muted">{todayLabel()}</span>
        {d && !d.firstTime && (
          <Link
            href="/shipments/new?repeat=last"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-btn border border-line-strong bg-white px-[18px] text-sm font-semibold hover:bg-[#F1F5F4]"
          >
            <Glyph name="repeat" />
            Repeat last shipment
          </Link>
        )}
        <Link
          href="/shipments/new"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-btn bg-brand px-[18px] text-sm font-semibold text-white hover:bg-brand-dark"
        >
          <Glyph name="plus" />
          Book a shipment
        </Link>
      </div>

      <div className={`flex min-w-0 flex-col gap-4 ${firstTime ? 'xl:col-span-2' : ''}`}>
        {d?.firstTime && <SetupSteps setup={d.setup} />}

        {!firstTime &&
          (loading ? (
            <KpiGrid>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-[88px] rounded-card border border-line bg-white px-4 py-4">
                  <Skeleton lines={2} />
                </div>
              ))}
            </KpiGrid>
          ) : failed('today') || !d?.today ? (
            <SectionError title="Today's shipments" onRetry={res.reload} />
          ) : (
            <HomeKpis t={d.today} />
          ))}

        {decisions}

        {!firstTime &&
          (loading ? (
            <SectionSkeleton title="Shipment exceptions" />
          ) : failed('exceptions') || !d?.exceptions ? (
            <SectionError title="Shipment exceptions" onRetry={res.reload} />
          ) : (
            <ExceptionsCard data={d.exceptions} />
          ))}
      </div>

      {!firstTime && <AiInsightsRail />}
    </div>
  );
}
