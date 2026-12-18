'use client';

import type { DriverCopy } from '@/constants/driver.copy';
import { digitsOnly } from '@/utils/driver-chat.utils';
import { Field, INPUT_CLASS } from './parts';

export interface Quantity {
  good: string;
  damaged: string;
  remarks: string;
}

/** What is wrong with one of the two numbers, or false. Damaged must be entered, even as 0. */
export function quantityError(q: Quantity, key: 'good' | 'damaged', t: DriverCopy): string | false {
  if (!q[key]) return t.quantity.missing;
  return key === 'good' && !!q.damaged && Number(q.good) + Number(q.damaged) === 0 && t.quantity.zero;
}

/** Good, damaged and remarks. */
export function QuantityForm({
  value,
  onChange,
  checked,
  t,
}: {
  value: Quantity;
  onChange: (q: Quantity) => void;
  /** Show what is missing (after a tap on Send). */
  checked: boolean;
  t: DriverCopy;
}) {
  const number = (key: 'good' | 'damaged', label: string) => {
    const error = checked && quantityError(value, key, t);
    return (
      <Field id={`driver-${key}`} label={label} error={error}>
        <input
          id={`driver-${key}`}
          inputMode="numeric"
          autoComplete="off"
          value={value[key]}
          aria-invalid={!!error}
          aria-describedby={error ? `driver-${key}-err` : undefined}
          onChange={(e) => onChange({ ...value, [key]: digitsOnly(e.target.value) })}
          className={`${INPUT_CLASS} !text-2xl font-bold tabular`}
        />
      </Field>
    );
  };
  return (
    <>
      {number('good', t.quantity.good)}
      {number('damaged', t.quantity.damaged)}
      <Field id="driver-remarks" label={t.quantity.remarks}>
        <input
          id="driver-remarks"
          value={value.remarks}
          maxLength={200}
          autoComplete="off"
          onChange={(e) => onChange({ ...value, remarks: e.target.value })}
          className={INPUT_CLASS}
        />
      </Field>
    </>
  );
}
