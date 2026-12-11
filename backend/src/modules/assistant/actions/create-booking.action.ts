import { prisma } from '../../../lib/prisma';
import { HttpError } from '../../../errors/http-error';
import { inr } from '../../../utils/format.utils';
import { PACKAGE_UNITS } from '../../../constants/master.constants';
import { truckTypeNames } from '../../masters/vehicle-type.service';
import { insertTrip, previewBooking, readBooking, recordNewTrip } from '../../trips/booking.service';
import type { ActionDefinition, SummaryLine } from '../assistant.types';
import { matchAddress, option, OPTION_LIMIT, str, where } from '../tools/booking.tools';

export const OFFERED_LABEL = 'Offered to';
export const offeredText = (name: string, rate: number) => `${name} at ${inr(rate)} (contract rate)`;

/** The booking form's field names, so field errors read the way the model asks the user. */
const FIELD_NAME: Record<string, string> = { pickupAddressId: 'pickup', dropAddressId: 'drop' };

const FIELDS = {
  pickup: { type: 'string', description: 'Saved pickup address: its name or city, as listed by list_addresses' },
  drop: { type: 'string', description: 'Saved drop address: its name or city, as listed by list_addresses' },
  pickupDate: { type: 'string', description: 'Pickup date, YYYY-MM-DD' },
  // Read when the tool list is sent, so it follows the TruckType master data.
  get truckType() {
    return { type: 'string', enum: truckTypeNames() };
  },
  material: { type: 'string', description: 'What is being moved' },
  packageQty: { type: 'number', description: 'How many packages of the material, a whole number' },
  packageUnit: { type: 'string', enum: [...PACKAGE_UNITS] },
  weightTonnes: { type: 'number', description: 'Weight in tonnes, e.g. 14' },
  receiverContact: { type: 'string' },
  reference: { type: 'string', description: "The shipper's own reference" },
  notes: { type: 'string' },
  deliveryOrderNo: { type: 'string' },
  reportingAt: { type: 'string', description: 'When the truck must be at the plant, YYYY-MM-DDTHH:mm (India time)' },
};

/** Shipper: book a truck. Same validation, rate order and audit as the booking screen. */
export const createBookingAction: ActionDefinition = {
  kind: 'CREATE_BOOKING',
  title: 'New booking',
  confirmLabel: 'Confirm booking',
  tool: {
    name: 'prepare_booking',
    label: 'Preparing the booking',
    description:
      'Prepare a booking for the user to confirm. Creates nothing: the user must press Confirm on the card. Call it only when pickup, drop, pickupDate, truckType, material, packageQty, packageUnit, weightTonnes and reportingAt are all known. Returns what will happen, or problems to ask the user about.',
    parameters: {
      type: 'object',
      properties: FIELDS,
      required: ['pickup', 'drop', 'pickupDate', 'truckType', 'material', 'packageQty', 'packageUnit', 'weightTonnes'],
    },
  },

  async prepare(ctx, args) {
    const pickupText = str(args.pickup);
    const dropText = str(args.drop);
    const addresses = await prisma.address.findMany({ where: { companyId: ctx.companyId, isActive: true } });
    const problems: Record<string, unknown>[] = [];
    const resolve = (field: 'pickup' | 'drop', text: string, bad: string) => {
      if (!text) return problems.push({ field, problem: `Ask the user for the ${field} address.` }), undefined;
      const { address, options } = matchAddress(
        addresses.filter((a) => a.kind !== bad),
        text,
      );
      if (!address)
        problems.push({
          field,
          problem: options.length
            ? `"${text}" matches several saved addresses; ask which one.`
            : `"${text}" is not a saved ${field} address; offer the options or ask again.`,
          options: (options.length ? options : addresses.filter((a) => a.kind !== bad))
            .slice(0, OPTION_LIMIT)
            .map(option),
        });
      return address;
    };
    const pickup = resolve('pickup', pickupText, 'DROP');
    const drop = resolve('drop', dropText, 'PICKUP');
    if (problems.length) return { prepared: false, problems };

    const body = {
      pickupAddressId: pickup!.id,
      dropAddressId: drop!.id,
      pickupDate: str(args.pickupDate),
      truckType: str(args.truckType),
      material: str(args.material),
      // The booking form takes a list of materials; the assistant books one.
      materials: [{ name: str(args.material), packageQty: args.packageQty, packageUnit: str(args.packageUnit) }],
      weightTonnes: args.weightTonnes,
      receiverContact: str(args.receiverContact),
      reference: str(args.reference),
      notes: str(args.notes),
      deliveryOrderNo: str(args.deliveryOrderNo),
      reportingAt: str(args.reportingAt),
    };
    // The same validation and preview as POST /bookings/preview.
    let preview;
    try {
      preview = await previewBooking(ctx.companyId, body);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      if (!e.fields) return { prepared: false, error: e.message };
      const fields = Object.fromEntries(Object.entries(e.fields).map(([k, m]) => [FIELD_NAME[k] ?? k, m]));
      // Re-asking the reporting time: hand the model the pickup date so the form carries it (09:00) instead of a blank.
      if (e.fields.reportingAt && body.pickupDate)
        fields.reportingAt = `${e.fields.reportingAt} The pickup date is ${body.pickupDate}: ask again with reportingAt prefilled as ${body.pickupDate}T09:00.`;
      return { prepared: false, error: e.message, fields };
    }

    const first = 'offeredFirst' in preview ? preview.offeredFirst : undefined;
    const lines: SummaryLine[] = [
      { label: 'Pickup', value: where(pickup!) },
      { label: 'Drop', value: where(drop!) },
      { label: 'Pickup date', value: body.pickupDate },
      { label: 'Truck', value: body.truckType },
      { label: 'Material', value: `${body.material} (${Number(args.packageQty)} ${str(args.packageUnit)})` },
      { label: 'Weight', value: `${Number(body.weightTonnes)} t` },
    ];
    const optional: [string, string][] = [
      ['Receiver contact', body.receiverContact],
      ['Reference', body.reference],
      ['Delivery order no.', body.deliveryOrderNo],
      ['Reporting at', body.reportingAt.replace('T', ' ')],
      ['Notes', body.notes],
    ];
    for (const [label, value] of optional) if (value) lines.push({ label, value });
    const offer = first ? offeredText(first.name, first.rate) : undefined;
    if (offer) lines.push({ label: OFFERED_LABEL, value: offer });
    return { payload: body, lines, offerSnapshot: offer };
  },

  /** The date, contracts or addresses may have changed since the card was shown: the first offer must be the same. */
  async stale(ctx, payload, offerSnapshot) {
    const first = (await readBooking(payload, ctx.companyId)).candidates[0];
    return (first ? offeredText(first.carrierName, first.rate) : null) !== (offerSnapshot ?? null);
  },

  async confirm(tx, ctx, payload) {
    const booking = await readBooking(payload, ctx.companyId);
    const trip = await insertTrip(booking, { id: ctx.user.id, companyId: ctx.companyId }, tx);
    return {
      result: {
        message: `Booked ${trip.number}`,
        href: `/shipments/${trip.id}`,
        tripId: trip.id,
        tripNumber: trip.number,
      },
      // Audits and the first carrier's notification: the trip exists and is never undone.
      afterCommit: (meta) => recordNewTrip(trip, booking, ctx.user.id, 'assistant', meta),
    };
  },
};
