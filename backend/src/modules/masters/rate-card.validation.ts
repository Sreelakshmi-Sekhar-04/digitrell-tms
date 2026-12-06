import { Validator } from '../../validation/validator';
import { truckOptions } from '../../constants/master.constants';
import { cityCase } from './master.utils';

export interface RateLineInput {
  origin: string;
  destination: string;
  truckType: string;
  rate: number;
  detentionPerDay: number | null;
  freeHours: number | null;
  transitDays: number | null;
}

/**
 * Validates the card; errors on a line are keyed `lines.<index>.<field>` so the form can place them.
 * `keepTruckTypes`: truck types already on the saved card, so an old type may stay on a re-save.
 */
export function parseRateCard(body: Record<string, unknown>, keepTruckTypes: string[] = []) {
  const v = new Validator(body);
  const validFrom = v.text('validFrom', 'the start date');
  const validTo = v.text('validTo', 'the end date');
  const notes = v.text('notes', 'notes', { max: 300 });
  for (const [key, d] of [
    ['validFrom', validFrom],
    ['validTo', validTo],
  ] as const) {
    if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))) v.fail(key, 'Choose a valid date.');
  }
  if (validFrom && validTo && validTo < validFrom)
    v.fail('validTo', 'The end date must be on or after the start date.');

  const raw = Array.isArray(body.lines) ? (body.lines as Record<string, unknown>[]) : [];
  if (!raw.length) v.fail('lines', 'Add at least one rate: a pickup city, drop city, truck type and freight.');
  if (raw.length > 200) v.fail('lines', 'Keep a rate card under 200 rates.');
  const lines: RateLineInput[] = [];
  const seen = new Map<string, number>();
  raw.slice(0, 200).forEach((line, i) => {
    const lv = new Validator(line ?? {});
    const origin = lv.text('origin', 'the pickup city', { required: true, max: 60 });
    const destination = lv.text('destination', 'the drop city', { required: true, max: 60 });
    const truckType = lv.oneOf('truckType', 'truck type', truckOptions(...keepTruckTypes));
    const rate = lv.money('rate', 'the freight per shipment', { required: true });
    const detentionPerDay = lv.money('detentionPerDay', 'the detention per day');
    const freeHours =
      line?.freeHours == null || line.freeHours === '' ? null : lv.int('freeHours', 'free waiting hours', 0, 72);
    const transitDays =
      line?.transitDays == null || line.transitDays === '' ? null : lv.int('transitDays', 'transit days', 1, 15);
    if (origin && destination && origin.toLowerCase() === destination.toLowerCase())
      lv.fail('destination', 'Drop city must differ from pickup city.');
    if (origin && destination && truckType) {
      const key = `${origin.toLowerCase()}|${destination.toLowerCase()}|${truckType}`;
      if (seen.has(key)) lv.fail('destination', `Same lane and truck type as rate ${seen.get(key)! + 1}. Keep one.`);
      else seen.set(key, i);
    }
    for (const [field, msg] of Object.entries(lv.fields)) v.fail(`lines.${i}.${field}`, msg);
    if (!Object.keys(lv.fields).length) {
      lines.push({
        origin: cityCase(origin!),
        destination: cityCase(destination!),
        truckType: truckType!,
        rate: rate!,
        detentionPerDay,
        freeHours,
        transitDays,
      });
    }
  });
  v.done();
  return {
    validFrom: validFrom ? new Date(`${validFrom}T00:00:00.000Z`) : null,
    validTo: validTo ? new Date(`${validTo}T00:00:00.000Z`) : null,
    notes,
    lines,
  };
}
