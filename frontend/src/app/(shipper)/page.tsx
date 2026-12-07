'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { istGreeting } from '@/utils/date.utils';
import type { DashboardApproval, DashboardData } from '@/types/dashboard.types';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { SetupSteps } from '@/components/dashboard/SetupSteps';
import { DecisionsCard } from '@/components/dashboard/DecisionsCard';
import { Glyph } from '@/components/dashboard/Glyph';
import { MonthCard } from '@/components/dashboard/MonthCard';
import { AiInsightsPanel } from '@/components/dashboard/AiInsightsPanel';
import { SHIPPER_TARGET_HREF } from '@/components/dashboard/AiInsightParts';

export default function HomePage() {
  const { user } = useAuth();
  const toast = useToast();
  const res = useApi<DashboardData>('/insights/dashboard');
  const [busy, setBusy] = useState<string | null>(null);
  const d = res.data;
  const first = user?.name.split(' ')[0] ?? '';
  const limit = user?.approvalLimit ?? null;

  const approve = async (a: DashboardApproval) => {
    setBusy(a.id);
    try {
      await api(`/approvals/${a.id}/approve`, { method: 'POST' });
      toast({
        tone: 'success',
        title:
          a.kind === 'CLAIM'
            ? `Claim ${a.ref} approved and sent to the carrier.`
            : a.kind === 'AWARD'
              ? `${a.ref} awarded.`
              : a.kind === 'PAYMENT'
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

  const subtitle = !d
    ? 'Your month and decisions at a glance.'
    : d.firstTime
      ? `Welcome${user?.companyName ? `, ${user.companyName}` : ''}. Finish setup, then book your first truck.`
      : d.approvalsCount
        ? `${d.approvalsCount} decision${d.approvalsCount === 1 ? ' is' : 's are'} waiting for you.`
        : 'Nothing needs you right now. Everything is moving.';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight">
            Good {istGreeting()}, {first}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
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
      </div>

      {res.loading && !d && <Skeleton lines={4} />}
      {res.error && (
        <Card>
          <EmptyState
            title="Couldn't load your dashboard"
            action={
              <Button variant="secondary" onClick={res.reload}>
                Try again
              </Button>
            }
          >
            {res.error}
          </EmptyState>
        </Card>
      )}

      {d?.firstTime && <SetupSteps setup={d.setup} />}

      {d && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-4">
            <MonthCard month={d.month} />
            <DecisionsCard d={d} role={user?.role} limit={limit} busy={busy} onApprove={approve} />
          </div>
          {!d.firstTime && (
            <div className="flex min-w-0 flex-col gap-4">
              <AiInsightsPanel endpoint="/insights/ai" targetHref={SHIPPER_TARGET_HREF} pageHref="/ai-insights" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
