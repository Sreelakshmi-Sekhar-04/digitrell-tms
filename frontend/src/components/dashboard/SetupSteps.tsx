import { LinkButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { SETUP_TEXT } from '@/constants/dashboard.constants';
import type { DashboardData } from '@/types/dashboard.types';

/** First-time checklist: five steps to set up before the first shipment. */
export function SetupSteps({ setup }: { setup: DashboardData['setup'] }) {
  return (
    <Card className="p-4">
      <h2 className="text-lg font-semibold">Set up in five steps</h2>
      <p className="mb-4 mt-1 text-sm text-ink-muted">About 10 minutes. Quotes only go to carriers you approve.</p>
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {setup.map((s, i) => (
          <li key={s.id} className="flex flex-col gap-2.5 rounded-card border border-line p-4">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className={`flex h-7 w-7 flex-none items-center justify-center rounded-full text-sm font-bold ${s.done ? 'bg-brand text-white' : 'bg-brand-tint text-brand'}`}
              >
                {s.done ? '✓' : i + 1}
              </span>
              <span className="font-semibold">{s.title}</span>
            </div>
            <span className="text-sm text-ink-muted">{SETUP_TEXT[s.id]?.text}</span>
            {s.done ? (
              <Chip tone="success">Done</Chip>
            ) : (
              <LinkButton href={SETUP_TEXT[s.id]?.href ?? '/'} size="sm" variant="secondary" className="self-start">
                {SETUP_TEXT[s.id]?.cta}
              </LinkButton>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}
