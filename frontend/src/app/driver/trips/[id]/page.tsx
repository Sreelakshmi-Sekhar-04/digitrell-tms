'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useApi } from '@/hooks/useApi';
import type { DriverTrip } from '@/types/driver.types';
import { STEP_TONE } from '@/constants/driver.constants';
import { dateTimeIST } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { ErrorPanel } from '@/components/portal/PortalBits';
import { NextStepCard } from '@/components/driver/NextStepCard';
import { LocationDialog } from '@/components/driver/LocationDialog';
import { ProblemDialog } from '@/components/driver/ProblemDialog';
import { TripSections } from '@/components/driver/TripSections';
import { DriverExpenses } from '@/components/driver/DriverExpenses';

export default function DriverTripPage() {
  const { id } = useParams<{ id: string }>();
  const { data, setData, error, reload } = useApi<{ trip: DriverTrip }>(`/driver/trips/${id}`);
  const [problem, setProblem] = useState(false);
  const [location, setLocation] = useState(false);
  if (error)
    return (
      <div className="flex flex-col gap-3">
        <ErrorPanel message={error} onRetry={reload} />
        <Link href="/driver/trips" className="font-semibold text-brand-dark underline">
          Back to My trips
        </Link>
      </div>
    );
  if (!data)
    return (
      <Card className="p-5">
        <Skeleton lines={6} />
      </Card>
    );
  const t = data.trip;
  const onTrip = (trip: DriverTrip) => setData({ trip });

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb" className="text-[13px] text-ink-muted">
        <Link href="/driver/trips" className="inline-flex min-h-[44px] items-center hover:underline">
          My trips
        </Link>{' '}
        › {t.number}
      </nav>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[22px] font-bold leading-tight">
          {t.pickup?.city ?? '—'} → {t.drop?.city ?? '—'}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
          <span>{t.number}</span>
          <span data-testid="trip-status">
            <Chip tone={STEP_TONE[t.status] ?? 'neutral'}>{t.statusLabel}</Chip>
          </span>
        </div>
        {t.lastLocation && (
          <p className="text-xs text-ink-muted">
            Last location: {t.lastLocation}
            {t.lastUpdateAt ? ` · ${dateTimeIST(t.lastUpdateAt)}` : ''}
          </p>
        )}
      </div>
      {t.openIssue && (
        <p
          role="status"
          className="rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm text-[#7A1616]"
        >
          <strong>Open problem:</strong> {t.openIssue.description}
        </p>
      )}
      <NextStepCard key={t.nextStep} trip={t} onTrip={onTrip} onLocation={() => setLocation(true)} />
      <Button variant="secondary" className="min-h-[52px] w-full text-base" onClick={() => setProblem(true)}>
        Report a problem
      </Button>
      <TripSections trip={t} />
      <DriverExpenses trip={t} onChanged={(expenses, expenseApprovedTotal) => onTrip({ ...t, expenses, expenseApprovedTotal })} />
      <ProblemDialog trip={t} open={problem} onClose={() => setProblem(false)} onTrip={onTrip} />
      <LocationDialog trip={t} open={location} onClose={() => setLocation(false)} onTrip={onTrip} />
    </div>
  );
}
