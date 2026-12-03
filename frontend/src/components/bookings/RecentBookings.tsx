import { Card } from '@/components/ui/Card';
import type { RecentBooking } from '@/types/booking.types';

/** One-click repeat of the last few different bookings. */
export function RecentBookings({
  recent,
  onRepeat,
}: {
  recent: RecentBooking[] | undefined;
  onRepeat: (r: RecentBooking) => void;
}) {
  return (
    <Card className="p-5">
      <h2 className="mb-2.5 text-base font-semibold">Repeat a recent booking</h2>
      {recent && recent.length === 0 && (
        <p className="text-sm text-ink-muted">Your last three different bookings will appear here.</p>
      )}
      <div className="flex flex-col gap-2">
        {(recent ?? []).map((r, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onRepeat(r)}
            className="min-h-[56px] rounded-btn border border-line px-3 py-2.5 text-left text-sm hover:border-brand hover:bg-brand-soft"
          >
            <span className="block font-semibold">{r.lane}</span>
            <span className="mt-0.5 block text-xs text-ink-muted">
              {r.truckType} · {r.weightTonnes} t {r.material}
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}
