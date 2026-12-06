import { rupees } from '@/utils/format.utils';
import { SectionHead, Stat, StatGrid } from '@/components/dashboard/Stat';
import type { DashboardData } from '@/types/dashboard.types';

/** The month's shipments, on-time rate, freight awarded and PODs waiting. */
export function MonthCard({ month }: { month: DashboardData['month'] }) {
  const budgetNote = month.budget
    ? `${Math.round((month.spend / month.budget) * 100)}% of ${rupees(month.budget)} budget`
    : 'At contract rates';
  return (
    <section aria-labelledby="month-title" className="flex flex-col gap-2.5">
      <SectionHead id="month-title" title="This month" href="/reports" linkLabel="Reports" />
      <StatGrid label="This month">
        <Stat
          icon="truck"
          tint="teal"
          label="Shipments booked"
          value={String(month.trips)}
          note={`${month.delivered} delivered`}
          tone="muted"
        />
        <Stat
          icon="clock"
          tint="blue"
          label="On time"
          value={month.onTimePct != null ? `${month.onTimePct}%` : '—'}
          note={month.onTimePct != null ? 'Delivered by the ETA given at loading' : 'After your first deliveries'}
          tone={month.onTimePct != null && month.onTimePct >= 90 ? 'good' : 'muted'}
        />
        <Stat
          icon="coins"
          tint="green"
          label="Freight awarded"
          value={rupees(month.spend)}
          note={budgetNote}
          tone={month.budget && month.spend > month.budget ? 'warn' : 'muted'}
        />
        <Stat
          icon="document"
          tint="purple"
          label="PODs to review"
          value={String(month.podsPending)}
          note={month.podsPending ? 'Delivered, waiting for POD' : 'None waiting'}
          tone={month.podsPending ? 'warn' : 'muted'}
        />
      </StatGrid>
    </section>
  );
}
