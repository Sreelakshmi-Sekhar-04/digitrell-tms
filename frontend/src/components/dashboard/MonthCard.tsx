import { rupees } from '@/utils/format.utils';
import { Stat, StatGrid } from '@/components/dashboard/Stat';
import type { DashboardData } from '@/types/dashboard.types';
import { Delta } from '@/components/insights/IntelligenceParts';

/** The chosen month's shipments, on-time rate and freight awarded, plus PODs waiting now. */
export function MonthCard({ month }: { month: DashboardData['month'] }) {
  const budgetNote = month.budget
    ? `${Math.round((month.spend / month.budget) * 100)}% of ${rupees(month.budget)} budget`
    : 'At contract rates';
  const p = month.previous;
  const vs = month.current === false ? 'previous month' : 'same days last month';
  return (
    <StatGrid label={month.label ?? 'This month'}>
      <Stat
        large
        icon="truck"
        tint="teal"
        label="Shipments booked"
        value={String(month.trips)}
        note={`${month.delivered} delivered`}
        tone="muted"
        extra={p && <Delta vs={vs} cmp={{ current: month.trips, previous: p.trips }} f="count" better="none" />}
      />
      <Stat
        large
        icon="clock"
        tint="blue"
        label="On time"
        value={month.onTimePct != null ? `${month.onTimePct}%` : '—'}
        note={month.onTimePct != null ? 'Delivered by the ETA given at loading' : 'After your first deliveries'}
        tone={month.onTimePct != null && month.onTimePct >= 90 ? 'good' : 'muted'}
        extra={
          p &&
          month.onTimePct != null &&
          p.onTimePct != null && <Delta vs={vs} cmp={{ current: month.onTimePct, previous: p.onTimePct }} f="pct" />
        }
      />
      <Stat
        large
        icon="coins"
        tint="green"
        label="Freight awarded"
        value={rupees(month.spend)}
        note={budgetNote}
        tone={month.budget && month.spend > month.budget ? 'warn' : 'muted'}
        extra={p && <Delta vs={vs} cmp={{ current: month.spend, previous: p.spend }} f="rupees" better="none" />}
      />
      <Stat
        large
        icon="document"
        tint="purple"
        label="PODs to review"
        value={String(month.podsPending)}
        note={month.podsPending ? 'Delivered, waiting for POD' : 'None waiting'}
        tone={month.podsPending ? 'warn' : 'muted'}
      />
    </StatGrid>
  );
}
