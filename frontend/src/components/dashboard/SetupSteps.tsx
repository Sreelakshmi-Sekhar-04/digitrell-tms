import Link from 'next/link';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { SETUP_TEXT } from '@/constants/dashboard.constants';
import type { DashboardData } from '@/types/dashboard.types';

/** First-time checklist: five steps to set up before the first shipment. */
export function SetupSteps({ setup }: { setup: DashboardData['setup'] }) {
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">Set up in five steps</h2>
      <p className="mb-4 mt-1 text-sm text-ink-muted">About 10 minutes. Quotes only go to carriers you approve.</p>
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {setup.map((s, i) => (
          <li key={s.id} className="flex flex-col gap-2.5 rounded-xl border border-line p-4">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className={`flex h-7 w-7 flex-none items-center justify-center rounded-full text-[13px] font-bold ${s.done ? 'bg-brand text-white' : 'bg-brand-tint text-brand'}`}
              >
                {s.done ? '✓' : i + 1}
              </span>
              <span className="font-semibold">{s.title}</span>
            </div>
            <span className="text-[13px] leading-relaxed text-ink-muted">{SETUP_TEXT[s.id]?.text}</span>
            {s.done ? (
              <Chip tone="success">Done</Chip>
            ) : (
              <Link
                href={SETUP_TEXT[s.id]?.href ?? '/'}
                className="inline-flex min-h-[36px] items-center self-start rounded-lg border border-line-strong px-3 text-[13px] font-semibold hover:bg-[#F1F5F4]"
              >
                {SETUP_TEXT[s.id]?.cta}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}
