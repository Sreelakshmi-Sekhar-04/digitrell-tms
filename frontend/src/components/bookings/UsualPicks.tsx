'use client';

import { Card } from '@/components/ui/Card';
import type { BookingHabitsData } from '@/types/booking.types';

type Route = BookingHabitsData['routes'][number];
type Goods = BookingHabitsData['goods'][number];

const PILL =
  'min-h-[30px] max-w-full truncate rounded-full border border-line-strong bg-surface px-3 text-left text-xs font-medium touch:min-h-[44px] text-ink-soft hover:border-brand hover:bg-brand-tint';

/**
 * "Create a new shipment" from the user's habits: the usual routes (pickup and drop in one click) and the usual goods
 * (material, packages and weight). The same suggestions as the assistant (GET /bookings/suggestions). Hidden without history.
 */
export function UsualPicks({
  habits,
  onRoute,
  onGoods,
}: {
  habits: BookingHabitsData | null | undefined;
  onRoute: (r: Route) => void;
  onGoods: (g: Goods) => void;
}) {
  if (!habits || (habits.routes.length === 0 && habits.goods.length === 0)) return null;
  return (
    <Card className="p-4" data-testid="usual-picks">
      <h2 className="mb-1 text-lg font-semibold">Your usual</h2>
      <p className="mb-2.5 text-xs text-ink-muted">One click fills that part of a new shipment.</p>
      {habits.routes.length > 0 && (
        <div role="group" aria-label="Usual routes" className="mb-2.5 flex flex-wrap gap-1.5">
          {habits.routes.slice(0, 4).map((r) => (
            <button key={`${r.pickupAddressId}-${r.dropAddressId}`} type="button" data-testid="usual-route" className={PILL} onClick={() => onRoute(r)} title={r.lane}>
              {r.pickupName} → {r.dropName}
            </button>
          ))}
        </div>
      )}
      {habits.goods.length > 0 && (
        <div role="group" aria-label="Usual goods" className="flex flex-wrap gap-1.5">
          {habits.goods.slice(0, 4).map((g) => (
            <button key={`${g.material}-${g.packageUnit}`} type="button" data-testid="usual-goods" className={PILL} onClick={() => onGoods(g)}>
              {[g.material, g.packageQty && g.packageUnit ? `${g.packageQty} ${g.packageUnit.toLowerCase()}` : '', g.weightTonnes ? `${g.weightTonnes} t` : '']
                .filter(Boolean)
                .join(' · ')}
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}
