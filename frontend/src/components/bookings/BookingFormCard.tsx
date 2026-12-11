import Link from 'next/link';
import type { FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { RouteSection, type SectionProps } from '@/components/bookings/RouteSection';
import { LoadSection } from '@/components/bookings/LoadSection';
import { ReceiverSection } from '@/components/bookings/ReceiverSection';
import { ConsigneePicker } from '@/components/bookings/ConsigneePicker';
import { OfferOrder } from '@/components/bookings/OfferOrder';
import type { LaneInfo } from '@/types/booking.types';
import type { Address } from '@/types/master.types';

interface Props extends SectionProps {
  pickups: Address[];
  drops: Address[];
  laneInfo: LaneInfo | null;
  /** The carriers for a newly chosen route are loading. */
  laneLoading?: boolean;
  formError: { message: string; noRate?: boolean } | null;
  isLogisticsHead: boolean;
  showMore: boolean;
  onToggleMore: () => void;
  busy: boolean;
  onSubmit: (e: FormEvent) => void;
  onClear: () => void;
}

/** The booking form: route, cargo, optional receiver details and the review button. */
export function BookingFormCard({
  form,
  errors,
  set,
  clearErrors,
  pickups,
  drops,
  laneInfo,
  laneLoading,
  formError,
  isLogisticsHead,
  showMore,
  onToggleMore,
  busy,
  onSubmit,
  onClear,
}: Props) {
  return (
    <Card className="p-6">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-[18px]">
        {formError && (
          <div
            role="alert"
            className="rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm text-[#7A1616]"
          >
            <strong>{formError.message}</strong>
            {formError.noRate && isLogisticsHead && (
              <>
                {' '}
                <Link href="/masters?tab=rate-cards" className="font-semibold underline">
                  Open Master data › Rate cards
                </Link>
              </>
            )}
            {formError.noRate && !isLogisticsHead && <> Ask your logistics head to add a rate card.</>}
          </div>
        )}
        <RouteSection form={form} errors={errors} set={set} clearErrors={clearErrors} pickups={pickups} drops={drops} />
        <ConsigneePicker form={form} errors={errors} set={set} drops={drops} />
        <LoadSection form={form} errors={errors} set={set} clearErrors={clearErrors} />
        {/* Always shown: the carriers for the route fill in once pickup, drop, truck type and date are chosen. */}
        <OfferOrder
          info={
            laneInfo?.ready && form.pickupAddressId && form.dropAddressId && form.truckType && form.pickupDate
              ? laneInfo
              : null
          }
          form={form}
          errors={errors}
          set={set}
          canEditMasters={isLogisticsHead}
          loading={laneLoading}
        />
        <Button variant="ghost" size="sm" className="self-start" aria-expanded={showMore} onClick={onToggleMore}>
          {showMore ? '− Fewer details' : '+ Receiver contact and notes'}
        </Button>
        {showMore && <ReceiverSection form={form} errors={errors} set={set} clearErrors={clearErrors} />}
        <div className="flex flex-wrap items-center gap-2.5 border-t border-line-faint pt-[18px]">
          <Button type="submit" loading={busy}>
            Review and confirm
          </Button>
          <Button variant="secondary" onClick={onClear}>
            Clear
          </Button>
          <span className="text-[13px] text-ink-muted">Draft is saved on this device as you type.</span>
        </div>
      </form>
    </Card>
  );
}
