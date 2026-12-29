import { Icon, type IconName } from '@/components/ui/Icon';

export type GlyphName = Extract<
  IconName,
  'truck' | 'clock' | 'coins' | 'document' | 'inbox' | 'receipt' | 'percent' | 'bank' | 'gavel' | 'alert' | 'repeat' | 'plus' | 'hourglass' | 'search' | 'chevron' | 'mail' | 'signout'
>;
export type Tint = 'teal' | 'blue' | 'green' | 'purple' | 'orange' | 'red';

const TINT: Record<Tint, string> = {
  teal: 'bg-brand-tint text-brand',
  blue: 'bg-tone-progress-bg text-tone-progress',
  green: 'bg-tone-success-bg text-tone-success',
  purple: 'bg-tone-billing-bg text-tone-billing',
  orange: 'bg-tone-action-bg text-tone-action',
  red: 'bg-tone-danger-bg text-tone-danger',
};

/** Decorative stroke icon (the text next to it carries the meaning). */
export function Glyph({ name, size = 18, className = '' }: { name: GlyphName; size?: number; className?: string }) {
  return <Icon name={name} size={size} className={className} />;
}

/** Soft tinted rounded square holding a glyph. */
export function IconTile({
  name,
  tint,
  box = 36,
  size = 20,
}: {
  name: GlyphName;
  tint: Tint;
  box?: number;
  size?: number;
}) {
  return (
    <span
      aria-hidden="true"
      style={{ width: box, height: box }}
      className={`inline-flex shrink-0 items-center justify-center rounded-[10px] ${TINT[tint]}`}
    >
      <Glyph name={name} size={size} />
    </span>
  );
}
