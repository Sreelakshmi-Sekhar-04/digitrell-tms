import { istDate, nowIstLocal } from '@/utils/date.utils';
import type { AssistantForm } from '@/types/assistant.types';

const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * A prefilled value counts only if the server would accept it: a choice must match one of today's options (ignoring
 * case, and the option's own spelling is used), a date must not be past. A material may be new text. Anything else
 * is left blank so the chat asks. Returns the values to keep and the labels that were dropped.
 */
export function cleanPrefill(
  fields: AssistantForm['fields'],
  prefill: Record<string, string | number>,
): { kept: Record<string, string>; dropped: string[] } {
  const kept: Record<string, string> = {};
  const dropped: string[] = [];
  for (const f of fields) {
    const raw = prefill[f.key];
    if (raw === undefined || raw === '') continue;
    if (f.kind === 'choice' && f.options?.length) {
      const hit = f.options.find((o) => norm(o) === norm(raw));
      if (hit) kept[f.key] = hit;
      else if (f.key === 'material') kept[f.key] = String(raw);
      else dropped.push(f.label);
    } else if (f.kind === 'date' && !(String(raw) >= istDate(0) && String(raw) <= istDate(60))) {
      dropped.push(f.label);
    } else if (f.kind === 'datetime' && String(raw) < nowIstLocal()) {
      dropped.push(f.label);
    } else if (f.kind === 'number' && !(Number.isFinite(Number(raw)) && Number(raw) > 0)) {
      dropped.push(f.label);
    } else kept[f.key] = String(raw);
  }
  // A weight means nothing without its unit: both stay or neither does.
  if (kept.weight !== undefined && !kept.weightUnit) {
    delete kept.weight;
    dropped.push(fields.find((f) => f.key === 'weight')?.label ?? 'Weight');
  }
  return { kept, dropped };
}

/** What a Repeat never copies: the schedule and the quantity belong to the new shipment. */
export const REPEAT_SKIPS = ['pickupDate', 'reportingAt', 'packageQty'];
