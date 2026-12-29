import Link from 'next/link';
import type { FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { RadioCards } from '@/components/ui/Choice';
import {
  DeliveryField,
  PlacesSection,
  TimingSection,
  PICKUP_ID,
  type LocationActions,
  type SectionProps,
} from '@/components/bookings/RouteSection';
import { BudgetSection, CargoSection } from '@/components/bookings/LoadSection';
import { ReceiverSection } from '@/components/bookings/ReceiverSection';
import { NoFreeDays } from '@/components/bookings/NoFreeDays';
import { ConsignmentSection } from '@/components/bookings/ConsignmentSection';
import { OfferOrder } from '@/components/bookings/OfferOrder';
import { TruckSuggestions } from '@/components/bookings/TruckSuggestions';
import { BookingGroup } from '@/components/bookings/BookingGroup';
import type { RouteAvailabilityState } from '@/hooks/useRouteAvailability';
import type { ContractSummary, LaneInfo, SourcingMode } from '@/types/booking.types';
import type { Address } from '@/types/master.types';
import { isIntrastate } from '@/utils/eway.utils';

/** What the page tells the shipper after it cleared or changed something for them. */
export interface BookingNotes {
  /** The chosen truck is no longer suggested. */
  truck?: string;
  /** The chosen truck's free-truck state changed after the date or weight was entered. */
  fleet?: string;
  /** Ticked carriers that are no longer listed. */
  carriers?: string;
}

interface Props extends SectionProps, LocationActions {
  pickups: Address[];
  drops: Address[];
  laneInfo: LaneInfo | null;
  /** The carriers for a newly chosen route, truck or date are loading. */
  laneLoading?: boolean;
  /** The suggested delivery time (datetime-local); '' until the route is known. */
  suggestedDelivery: string;
  /** Names for a ticked carrier. */
  contracts: ContractSummary[] | null;
  availability: RouteAvailabilityState;
  notes: BookingNotes;
  onPickTruck: (truckType: string) => void;
  /** The shipper pressed Review while the carriers were loading; it goes ahead when they arrive. */
  waiting: boolean;
  /** The form was filled from a draft or a recent shipment before a method was chosen. */
  filledNote: boolean;
  formError: { message: string; noRate?: boolean } | null;
  /** No carrier is free on the chosen day: the sentence and the nearest days that have one. */
  noFree: { message: string; days: string[] } | null;
  onPickDay: (day: string) => void;
  isLogisticsHead: boolean;
  showMore: boolean;
  onToggleMore: () => void;
  busy: boolean;
  onSubmit: (e: FormEvent) => void;
  onClear: () => void;
}

const focusId = (id: string) => {
  const el = document.getElementById(id);
  el?.scrollIntoView({ block: 'center' });
  el?.focus();
};

const Note = ({ text, testId }: { text?: string; testId: string }) =>
  text ? (
    <p role="status" data-testid={testId} className="rounded-xl bg-[#FFF8EC] px-4 py-3 text-sm font-semibold text-[#6B4300]">
      {text}
    </p>
  ) : null;

/**
 * The booking form in titled groups: 1 how to book, 2 route, 3 truck type (suggested for the method and route),
 * 4 shipment details and carriers, then optional receiver details and review. Later groups appear as the earlier ones are
 * answered; what was typed stays in the form while a group is hidden.
 */
export function BookingFormCard({
  form,
  errors,
  set,
  clearErrors,
  pickups,
  drops,
  onAddLocation,
  onEditLocation,
  laneInfo,
  laneLoading,
  suggestedDelivery,
  contracts,
  availability,
  notes,
  onPickTruck,
  waiting,
  filledNote,
  formError,
  noFree,
  onPickDay,
  isLogisticsHead,
  showMore,
  onToggleMore,
  busy,
  onSubmit,
  onClear,
}: Props) {
  const mode = form.sourcingMode;
  const placesChosen = !!form.pickupAddressId && !!form.dropAddressId;
  const showTruck = !!mode && placesChosen;
  const showRest = showTruck && !!form.truckType;
  const infoReady = !!(laneInfo?.ready && form.truckType && form.pickupDate);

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
        {noFree && <NoFreeDays message={noFree.message} days={noFree.days} onPick={onPickDay} />}
        {!noFree && !laneInfo?.unavailable && !!laneInfo?.leftOut && (
          <p role="status" data-testid="left-out-note" className="rounded-xl bg-[#FFF8EC] px-4 py-3 text-sm font-semibold text-[#6B4300]">
            {laneInfo.leftOut} usual {laneInfo.leftOut === 1 ? 'carrier has' : 'carriers have'} no free truck or driver that day.
          </p>
        )}
        {filledNote && !mode && (
          <p role="status" data-testid="filled-note" className="rounded-xl bg-brand-soft px-4 py-3 text-sm text-ink-soft">
            Filled in from your recent shipment. Choose how to book it to continue.
          </p>
        )}
        <BookingGroup step={1} title="How would you like to book your shipment?">
          <RadioCards
            label="Booking method"
            required
            value={mode}
            onChange={(v) => set('sourcingMode', v as SourcingMode)}
            error={errors.sourcingMode}
            options={[
              {
                value: 'CONTRACT',
                label: 'Contract',
                help: 'Offer the shipment at your contract rate to one carrier you choose. Only that carrier gets the enquiry.',
              },
              {
                value: 'BROADCAST',
                label: 'Broadcast',
                help: 'The request is shared with eligible carriers when you confirm. They quote, you compare and award one.',
              },
            ]}
          />
        </BookingGroup>

        {mode && (
          <BookingGroup step={2} title="Route" hint="Pickup and drop. The trucks you can book show as soon as both are chosen.">
            <PlacesSection
              form={form}
              errors={errors}
              set={set}
              clearErrors={clearErrors}
              pickups={pickups}
              drops={drops}
              onAddLocation={onAddLocation}
              onEditLocation={onEditLocation}
            />
          </BookingGroup>
        )}

        {showTruck && (
          <BookingGroup
            step={3}
            title="Truck type"
            hint={
              mode === 'CONTRACT'
                ? 'Only trucks your contract carriers run on this route.'
                : 'Only trucks the carriers who can be asked run on this route.'
            }
          >
            <Note text={notes.truck} testId="truck-note" />
            <TruckSuggestions
              availability={availability}
              mode={mode as SourcingMode}
              truckType={form.truckType}
              bodyType={form.bodyType ?? ''}
              error={errors.truckType}
              onPick={onPickTruck}
              onBodyType={(b) => set('bodyType', b)}
              onChangeRoute={() => focusId(PICKUP_ID)}
              onSwitchMode={(m) => set('sourcingMode', m)}
            />
          </BookingGroup>
        )}

        {showRest && (
          <>
            <BookingGroup
              step={4}
              title="Shipment details and carriers"
              hint={
                mode === 'CONTRACT'
                  ? 'What is going, when, then the carriers at their contract rate for this route and truck.'
                  : 'What is going, when, then who will be asked to quote.'
              }
            >
              <Note text={notes.fleet} testId="fleet-note" />
              <CargoSection
                form={form}
                errors={errors}
                set={set}
                clearErrors={clearErrors}
                intrastate={isIntrastate(
                  pickups.find((a) => a.id === form.pickupAddressId),
                  drops.find((a) => a.id === form.dropAddressId),
                )}
              />
              <TimingSection form={form} errors={errors} set={set} clearErrors={clearErrors} />
              <DeliveryField form={form} errors={errors} set={set} clearErrors={clearErrors} suggestion={suggestedDelivery} />
              <Note text={notes.carriers} testId="carriers-note" />
              {mode && (
                <OfferOrder
                  mode={mode}
                  info={infoReady ? laneInfo : null}
                  contracts={contracts}
                  availability={availability.data}
                  form={form}
                  errors={errors}
                  set={set}
                  canEditMasters={isLogisticsHead}
                  loading={laneLoading}
                />
              )}
              <BudgetSection form={form} errors={errors} set={set} clearErrors={clearErrors} />
            </BookingGroup>
            <Button variant="ghost" size="sm" className="self-start" aria-expanded={showMore} onClick={onToggleMore}>
              {showMore ? '− Fewer details' : '+ Receiver, LR terms and notes'}
            </Button>
            {showMore && (
              <>
                <ReceiverSection form={form} errors={errors} set={set} clearErrors={clearErrors} />
                <ConsignmentSection form={form} errors={errors} set={set} clearErrors={clearErrors} />
              </>
            )}
          </>
        )}
        <div className={`flex flex-wrap items-center gap-2.5 ${showRest ? 'border-t border-line-faint pt-[18px]' : ''}`}>
          {showRest && (
            <Button type="submit" loading={busy}>
              Review and confirm
            </Button>
          )}
          {waiting && (
            <span role="status" data-testid="review-waiting" className="text-[13px] text-ink-muted">
              Loading the carriers for this route, then your review opens…
            </span>
          )}
          <Button variant="secondary" onClick={onClear}>
            Clear
          </Button>
          <span className="text-[13px] text-ink-muted">Draft is saved on this device as you type.</span>
        </div>
      </form>
    </Card>
  );
}
