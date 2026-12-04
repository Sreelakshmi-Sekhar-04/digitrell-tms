'use client';

import { useEffect, useState } from 'react';
import { dateTimeIST } from '@/utils/date.utils';

/** "3 h 20 min left", "12 min left" or "Closed": time to a deadline, refreshed every 30 seconds. */
export function remaining(iso: string, now = Date.now()) {
  const mins = Math.ceil((new Date(iso).getTime() - now) / 60000);
  if (mins <= 0) return null;
  if (mins < 60) return `${mins} min left`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 48) return `${Math.round(h / 24)} days left`;
  return `${h} h${m ? ` ${String(m).padStart(2, '0')} min` : ''} left`;
}

export function Countdown({ until, closedText = 'Time is up' }: { until: string | null; closedText?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  if (!until) return null;
  const left = remaining(until, now);
  return (
    <span title={dateTimeIST(until)}>
      {left ?? closedText}
      <span className="text-ink-muted"> · {dateTimeIST(until)}</span>
    </span>
  );
}
