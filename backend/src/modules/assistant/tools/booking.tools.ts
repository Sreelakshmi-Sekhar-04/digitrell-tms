import type { Address } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { HttpError } from '../../../errors/http-error';
import { TRUCK_TYPES } from '../../../constants/master.constants';
import { previewBooking } from '../../trips/booking.service';
import { MAX_LIST_ITEMS } from '../assistant.constants';
import { OFFERED_LABEL, offeredText, savePendingBooking, type SummaryLine } from '../assistant.actions';
import type { Tool } from './shipper.tools';

const KIND_LABEL: Record<string, string> = { PICKUP: 'pickup', DROP: 'drop', BOTH: 'pickup or drop' };
const OPTION_LIMIT = 8;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const option = (a: Address) => ({ name: a.name, city: a.city });
const where = (a: Address) => `${a.name}, ${a.city}`;

/** Exact name, else exact city, else a part of the name or city. One match resolves; none or several do not. */
function matchAddress(list: Address[], text: string): { address?: Address; options: Address[] } {
  const t = norm(text);
  const tiers = [
    list.filter((a) => norm(a.name) === t),
    list.filter((a) => norm(a.city) === t),
    list.filter((a) => norm(a.name).includes(t) || norm(a.city).includes(t)),
  ];
  const hit = tiers.find((m) => m.length > 0) ?? [];
  return hit.length === 1 ? { address: hit[0], options: [] } : { options: hit };
}

const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

/** The booking form's field names, so field errors read the way the model asks the user. */
const FIELD_NAME: Record<string, string> = { pickupAddressId: 'pickup', dropAddressId: 'drop' };

const FIELDS = {
  pickup: { type: 'string', description: 'Saved pickup address: its name or city, as listed by list_addresses' },
  drop: { type: 'string', description: 'Saved drop address: its name or city, as listed by list_addresses' },
  pickupDate: { type: 'string', description: 'Pickup date, YYYY-MM-DD' },
  truckType: { type: 'string', enum: [...TRUCK_TYPES] },
  material: { type: 'string', description: 'What is being moved' },
  weightTonnes: { type: 'number', description: 'Weight in tonnes, e.g. 14' },
  receiverContact: { type: 'string' },
  reference: { type: 'string', description: "The shipper's own reference" },
  notes: { type: 'string' },
  deliveryOrderNo: { type: 'string' },
  reportingAt: { type: 'string', description: 'When the truck must be at the plant, YYYY-MM-DDTHH:mm (India time)' },
};

export const BOOKING_TOOLS: Tool[] = [
  {
    spec: {
      name: 'list_addresses',
      description:
        "The company's saved addresses (name, city, whether pickup or drop). Optional query filters by name or city.",
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
    },
    async run(ctx, args) {
      const q = norm(str(args.query));
      const rows = await prisma.address.findMany({
        where: { companyId: ctx.companyId, isActive: true },
        orderBy: { name: 'asc' },
      });
      const found = rows.filter((a) => !q || norm(a.name).includes(q) || norm(a.city).includes(q));
      return {
        total: found.length,
        addresses: found.slice(0, MAX_LIST_ITEMS).map((a) => ({ ...option(a), type: KIND_LABEL[a.kind] ?? a.kind })),
      };
    },
  },
  {
    spec: {
      name: 'prepare_booking',
      description:
        'Prepare a booking for the user to confirm. Creates nothing: the user must press Confirm on the card. Call it only when pickup, drop, pickupDate, truckType, material and weightTonnes are all known. Returns what will happen, or problems to ask the user about.',
      parameters: {
        type: 'object',
        properties: FIELDS,
        required: ['pickup', 'drop', 'pickupDate', 'truckType', 'material', 'weightTonnes'],
      },
    },
    async run(ctx, args) {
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
        return { prepared: false, error: e.message, fields };
      }

      const first = preview.offeredFirst;
      const lines: SummaryLine[] = [
        { label: 'Pickup', value: where(pickup!) },
        { label: 'Drop', value: where(drop!) },
        { label: 'Pickup date', value: body.pickupDate },
        { label: 'Truck', value: body.truckType },
        { label: 'Material', value: body.material },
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
      if (first) lines.push({ label: OFFERED_LABEL, value: offeredText(first.name, first.rate) });

      const action = await savePendingBooking(ctx, body, lines);
      if (ctx.prepared) ctx.prepared.action = action;
      return {
        prepared: true,
        summary: lines,
        carriersInLine: preview.carriers.length,
        next: 'Nothing is booked yet. Tell the user to check the card and press Confirm.',
      };
    },
  },
];
