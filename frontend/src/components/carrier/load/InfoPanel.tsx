import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import type { LoadDetail } from '@/types/carrier.types';

export function InfoPanel({
  title,
  chip,
  children,
}: {
  title: string;
  chip?: { label: string; tone: LoadDetail['tone'] };
  children: React.ReactNode;
}) {
  return (
    <Card className="p-5">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        {chip && <Chip tone={chip.tone}>{chip.label}</Chip>}
      </div>
      <div className="text-sm leading-relaxed text-ink-muted">{children}</div>
    </Card>
  );
}
