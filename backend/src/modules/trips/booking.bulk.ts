import { prisma } from '../../lib/prisma';
import { HttpError } from '../../errors/http-error';
import { byName, fieldsOf, type BulkSpec, type Checked } from '../../lib/bulk';
import { DIMENSION_UNITS, PACKAGE_UNITS } from '../../constants/master.constants';
import { truckTypeNames } from '../masters/vehicle-type.service';
import { istToday } from '../../utils/date.utils';
import { createTrip, readBooking, type ReadBooking } from './booking.service';

/**
 * Bulk upload of bookings (docs/shipper/BULK_UPLOAD.md, "Bookings"): same checks as the booking form.
 * No price column: like the form, each load is offered at the contract rates, cheapest carrier first.
 */

const DATE_HELP = 'Enter the pickup date as YYYY-MM-DD or DD-MM-YYYY.';

/** YYYY-MM-DD, DD-MM-YYYY or DD/MM/YYYY (day first) to YYYY-MM-DD, or null when not a real date. */
export function normaliseDate(s: string): string | null {
  const t = s.trim();
  let y: string, m: string, d: string;
  let x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (x) [, y, m, d] = x;
  else if ((x = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t))) [, d, m, y] = x;
  else return null;
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const dt = new Date(`${iso}T00:00:00.000Z`);
  return Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** "DD-MM-YYYY HH:mm" and the other date forms to what the booking form takes; unreadable text is left for its check. */
function normaliseDelivery(s: string): string {
  const [date = '', time, ...rest] = s.trim().split(/[ T]+/);
  const day = normaliseDate(date);
  if (!day || rest.length) return s.trim();
  return time ? `${day}T${time.padStart(5, '0')}` : day;
}

const weightKey = (raw: string) => {
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) ? String(Math.round(n * 1000)) : raw.trim();
};
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const compositeKey = (
  pickupId: string,
  dropId: string,
  date: string,
  truck: string,
  material: string,
  weightKg: string,
) => ['c', pickupId, dropId, date, truck, norm(material), weightKg].join('|');
const refKey = (reference: string) => `r|${norm(reference)}`;

/** `materials.0.packageQty` to the Package qty column; the row holds one material. */
const MATERIAL_COLUMN: Record<string, string> = {
  name: 'material',
  packageQty: 'packageQty',
  packageUnit: 'packageUnit',
  length: 'length',
  width: 'width',
  height: 'height',
  dimUnit: 'dimUnit',
};
const columnFor = (field: string) => {
  const m = /^materials\.\d+\.(\w+)$/.exec(field);
  if (m) return MATERIAL_COLUMN[m[1]] ?? 'material';
  return field === 'materials' ? 'material' : (FIELD_TO_COLUMN[field] ?? field);
};

// Form field names to spreadsheet column keys (the NO_CONTRACT_RATE error's `rate` field shows on the pickup column).
const FIELD_TO_COLUMN: Record<string, string> = { pickupAddressId: 'pickup', dropAddressId: 'drop', rate: 'pickup' };

export const bookingsBulk: BulkSpec<ReadBooking> = {
  kind: 'bookings',
  title: 'Shipments',
  noun: 'shipment',
  columns: [
    {
      key: 'reference',
      header: 'Your reference',
      example: 'PO-4471',
      help: 'Your own reference for this shipment. If given, it identifies the shipment: the same reference is never booked twice.',
    },
    {
      key: 'pickup',
      header: 'Pickup address',
      required: true,
      example: 'Pune Plant',
      help: 'Short name of a saved pickup address (see the Lists sheet).',
    },
    {
      key: 'drop',
      header: 'Drop address',
      required: true,
      example: 'Mumbai Warehouse',
      help: 'Short name of a saved drop address (see the Lists sheet).',
    },
    {
      key: 'pickupDate',
      header: 'Pickup date',
      required: true,
      get example() {
        return istToday(1);
      },
      help: 'YYYY-MM-DD, DD-MM-YYYY or DD/MM/YYYY. Not in the past, at most 60 days ahead.',
    },
    {
      key: 'truckType',
      header: 'Truck type',
      required: true,
      get example() {
        return truckTypeNames()[0] ?? '';
      },
      help: 'Choose from the list.',
      get options() {
        return truckTypeNames();
      },
    },
    {
      key: 'material',
      header: 'Material',
      required: true,
      example: 'Auto parts',
      help: 'What is being moved (one material per row; book separate rows for more).',
    },
    {
      key: 'packageQty',
      header: 'Package qty',
      required: true,
      example: '500',
      help: 'Number of packages, a whole number from 1 to 100000.',
    },
    {
      key: 'packageUnit',
      header: 'Package unit',
      required: true,
      example: PACKAGE_UNITS[0],
      help: 'Choose from the list.',
      options: PACKAGE_UNITS,
    },
    {
      key: 'length',
      header: 'Length',
      example: '40',
      help: 'Per package. Give length, width, height and unit together, or leave all blank.',
    },
    { key: 'width', header: 'Width', example: '30', help: 'Per package.' },
    { key: 'height', header: 'Height', example: '30', help: 'Per package.' },
    {
      key: 'dimUnit',
      header: 'Dimension unit',
      example: DIMENSION_UNITS[0],
      help: 'cm, m or ft.',
      options: DIMENSION_UNITS,
    },
    {
      key: 'oversized',
      header: 'Oversized',
      example: 'No',
      help: 'Yes for oversized or dimension-sensitive cargo; dimensions are then required.',
      options: ['Yes', 'No'],
    },
    { key: 'weightTonnes', header: 'Weight (tonnes)', required: true, example: '14', help: 'Between 0.1 and 60.' },
    { key: 'receiverContact', header: 'Receiver contact', example: 'Ravi 9876543210', help: 'Who receives the cargo.' },
    { key: 'notes', header: 'Notes for carrier', example: 'Call before arrival', help: 'Up to 200 characters.' },
    {
      key: 'expectedDeliveryAt',
      header: 'Expected delivery',
      get example() {
        return `${istToday(3)} 18:00`;
      },
      help: 'When the goods should arrive: YYYY-MM-DD HH:mm (India time) or a date alone. Blank: suggested from the route.',
    },
  ],

  async lists(ctx) {
    const addresses = await prisma.address.findMany({
      where: { companyId: ctx.user.companyId, isActive: true },
      orderBy: { name: 'asc' },
      select: { name: true, kind: true },
    });
    return {
      'Pickup addresses': addresses.filter((a) => a.kind !== 'DROP').map((a) => a.name),
      'Drop addresses': addresses.filter((a) => a.kind !== 'PICKUP').map((a) => a.name),
    };
  },

  async check(rows, ctx) {
    const companyId = ctx.user.companyId;
    const addresses = await prisma.address.findMany({ where: { companyId, isActive: true } });
    const find = byName(addresses);

    // Resolve each row's lookups first, so existing trips can be loaded once.
    const parsed = rows.map((r) => ({
      pickup: r.pickup ? find(r.pickup) : undefined,
      drop: r.drop ? find(r.drop) : undefined,
      date: r.pickupDate ? normaliseDate(r.pickupDate) : null,
    }));
    const refs = [...new Set(rows.map((r) => r.reference.trim()).filter(Boolean))];
    const dates = [...new Set(parsed.map((p) => p.date).filter((d): d is string => !!d))];
    const existing =
      refs.length || dates.length
        ? await prisma.trip.findMany({
            where: {
              shipperId: companyId,
              status: { not: 'CANCELLED' },
              OR: [
                ...(refs.length ? [{ reference: { in: refs, mode: 'insensitive' as const } }] : []),
                ...(dates.length ? [{ pickupDate: { in: dates.map((d) => new Date(`${d}T00:00:00.000Z`)) } }] : []),
              ],
            },
            select: {
              number: true,
              reference: true,
              pickupAddressId: true,
              dropAddressId: true,
              pickupDate: true,
              truckType: true,
              material: true,
              weightKg: true,
            },
          })
        : [];
    const booked = new Map<string, string>();
    for (const t of existing) {
      if (t.reference) booked.set(refKey(t.reference), t.number);
      if (t.pickupAddressId && t.dropAddressId && t.pickupDate && t.truckType && t.material && t.weightKg != null) {
        booked.set(
          compositeKey(
            t.pickupAddressId,
            t.dropAddressId,
            t.pickupDate.toISOString().slice(0, 10),
            t.truckType,
            t.material,
            String(Math.round(Number(t.weightKg))),
          ),
          t.number,
        );
      }
    }

    const out: Checked<ReadBooking>[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const { pickup, drop, date } = parsed[i];
      const errors: Record<string, string> = {};
      const unknown = (name: string) =>
        `No saved address called "${name}". Check the Lists sheet or add it under Master data → Addresses.`;
      if (r.pickup && !pickup) errors.pickup = unknown(r.pickup);
      if (r.drop && !drop) errors.drop = unknown(r.drop);
      if (r.pickupDate && !date) errors.pickupDate = DATE_HELP;

      // Duplicate rule from the doc: your reference if given, else the full booking details.
      const key = r.reference
        ? refKey(r.reference)
        : pickup && drop && date && r.truckType && r.material && r.weightTonnes
          ? compositeKey(pickup.id, drop.id, date, r.truckType, r.material, weightKey(r.weightTonnes))
          : undefined;
      const already = key ? booked.get(key) : undefined;
      if (already && !Object.keys(errors).length) {
        out.push({ status: 'DUPLICATE', errors: {}, key, note: `Already booked as ${already}` });
        continue;
      }

      const body = {
        reference: r.reference,
        pickupAddressId: pickup?.id ?? '',
        dropAddressId: drop?.id ?? '',
        pickupDate: date ?? r.pickupDate,
        truckType: r.truckType,
        materials: [
          {
            name: r.material,
            packageQty: r.packageQty,
            packageUnit: r.packageUnit,
            dimensions: { length: r.length, width: r.width, height: r.height, unit: r.dimUnit },
          },
        ],
        oversized: r.oversized,
        weightTonnes: r.weightTonnes,
        receiverContact: r.receiverContact,
        notes: r.notes,
        expectedDeliveryAt: normaliseDelivery(r.expectedDeliveryAt ?? ''),
      };
      const res = await fieldsOf(() => readBooking(body, companyId));
      for (const [field, message] of Object.entries(res.errors)) {
        const col = columnFor(field);
        if (!errors[col]) errors[col] = message; // our own name/date messages win over the generic ones
      }
      if (Object.keys(errors).length || !res.value) {
        out.push({ status: 'INVALID', errors, key });
        continue;
      }
      const b = res.value;
      out.push({
        status: 'NEW',
        errors: {},
        key,
        data: b,
        note: `${b.pickup.city} → ${b.drop.city}: offered first to ${b.candidates[0].carrierName} at ₹${b.candidates[0].rate.toLocaleString('en-IN')}${b.candidates.length > 1 ? `, ${b.candidates.length} carriers in line` : ''}`,
      });
    }
    return out;
  },

  async apply(row, ctx) {
    if (!row.data) throw new HttpError(400, 'VALIDATION_FAILED', 'This row could not be saved. Try it again.');
    const { trip } = await createTrip(row.data, ctx.user);
    return { ref: trip.id };
  },
};
