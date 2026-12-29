import { Button } from '@/components/ui/Button';

/** A datetime-local value in the browser's time, `hours` from now or tomorrow at 09:00. */
function local(hours: number | null) {
  const d = new Date();
  if (hours == null) {
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
  } else d.setTime(d.getTime() + hours * 3600_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const PICKS: [string, number | null][] = [
  ['+6 h', 6],
  ['+12 h', 12],
  ['+24 h', 24],
  ['Tomorrow 09:00', null],
];

/** One tap fills an ETA field. */
export function EtaQuick({ label, onPick }: { label: string; onPick: (value: string) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {PICKS.map(([text, h]) => (
        <Button key={text} size="sm" variant="secondary" onClick={() => onPick(local(h))}>
          {text}
        </Button>
      ))}
    </div>
  );
}
