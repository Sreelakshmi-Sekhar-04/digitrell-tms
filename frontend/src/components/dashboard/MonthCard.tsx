import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { rupees } from '@/utils/format.utils';
import { Stat } from '@/components/dashboard/Stat';
import type { DashboardData } from '@/types/dashboard.types';

/** The month's shipments, on-time rate, freight awarded and PODs waiting. */
export function MonthCard({ month }: { month: DashboardData['month'] }) {
  const budgetNote = month.budget
    ? `${Math.round((month.spend / month.budget) * 100)}% of ${rupees(month.budget)} budget`
    : 'At contract rates';
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[17px] font-semibold">This month</h2>
        <Link href="/reports" className="text-[13px] font-semibold text-brand-dark hover:underline">
          Reports
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Shipments booked" value={String(month.trips)} note={`${month.delivered} delivered`} tone="muted" />
        <Stat
          label="On time"
          value={month.onTimePct != null ? `${month.onTimePct}%` : '—'}
          note={month.onTimePct != null ? 'Delivered by the ETA given at loading' : 'After your first deliveries'}
          tone={month.onTimePct != null && month.onTimePct >= 90 ? 'good' : 'muted'}
        />
        <Stat
          label="Freight awarded"
          value={rupees(month.spend)}
          note={budgetNote}
          tone={month.budget && month.spend > month.budget ? 'warn' : 'muted'}
        />
        <Stat
          label="PODs to review"
          value={String(month.podsPending)}
          note={month.podsPending ? 'Delivered, waiting for POD' : 'None waiting'}
          tone={month.podsPending ? 'warn' : 'muted'}
        />
      </div>
    </Card>
  );
}
