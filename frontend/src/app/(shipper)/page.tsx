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
import { MonthCard } from '@/components/dashboard/MonthCard';
import { ActiveTripsCard } from '@/components/dashboard/ActiveTripsCard';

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
    ? 'Your decisions, active shipments and month at a glance.'
    : d.firstTime
      ? 'Welcome to DigitRell. Finish setup, then book your first truck.'
      : d.approvalsCount
        ? `${d.approvalsCount} decision${d.approvalsCount === 1 ? ' is' : 's are'} waiting for you.`
        : 'Nothing needs you right now. Everything is moving.';

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold">
            Good {istGreeting()}, {first}
          </h1>
          <p className="mt-1.5 text-[15px] text-ink-muted">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {d && !d.firstTime && (
            <Link
              href="/shipments/new?repeat=last"
              className="inline-flex min-h-[44px] items-center rounded-btn border border-line-strong bg-white px-[18px] text-sm font-semibold hover:bg-[#F1F5F4]"
            >
              Repeat last shipment
            </Link>
          )}
          <Link
            href="/shipments/new"
            className="inline-flex min-h-[44px] items-center rounded-btn bg-brand px-[18px] text-sm font-semibold text-white hover:bg-brand-dark"
          >
            + Book a shipment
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
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <DecisionsCard d={d} role={user?.role} limit={limit} busy={busy} onApprove={approve} />
          <MonthCard month={d.month} />
        </div>
      )}

      {d && !d.firstTime && <ActiveTripsCard trips={d.activeTrips} />}
    </div>
  );
}
