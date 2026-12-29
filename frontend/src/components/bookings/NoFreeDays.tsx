import { Button } from '@/components/ui/Button';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Sat 19 Dec" for a YYYY-MM-DD day. */
export const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

/**
 * No carrier has a free truck and driver on the chosen day: the server's sentence, and the nearest days on which one has,
 * as buttons that move the pickup date.
 */
export function NoFreeDays({ message, days, onPick }: { message: string; days: string[]; onPick: (day: string) => void }) {
  const head = message.split(' Free on:')[0]!;
  return (
    <div role="alert" data-testid="no-free-carrier" className="rounded-card border border-tone-danger-line bg-tone-danger-bg px-4 py-3 text-sm text-tone-danger-ink">
      <strong>{head}</strong>
      {days.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="font-semibold">Free on:</span>
          {days.map((d) => (
            <Button key={d} type="button" variant="secondary" data-testid="free-day" onClick={() => onPick(d)}>
              {dayLabel(d)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
