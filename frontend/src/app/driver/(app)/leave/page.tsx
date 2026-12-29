'use client';

import { useState } from 'react';
import { LeaveView } from '@/components/driver/LeaveView';
import { DriverCalendar } from '@/components/driver/DriverCalendar';
import { PageTitle } from '@/components/driver/DriverParts';

export default function DriverLeavePage() {
  // A free day tapped in the calendar opens the leave form on that day (n makes a repeat tap count).
  const [prefill, setPrefill] = useState<{ date: string; n: number } | null>(null);
  return (
    <div className="pb-24 lg:pb-0">
      <PageTitle subtitle="See your month, and ask your transporter for days off.">My schedule</PageTitle>
      <div className="mb-4 lg:max-w-xl">
        <DriverCalendar onAskLeave={(date) => setPrefill({ date, n: (prefill?.n ?? 0) + 1 })} />
      </div>
      <LeaveView prefill={prefill} />
    </div>
  );
}
