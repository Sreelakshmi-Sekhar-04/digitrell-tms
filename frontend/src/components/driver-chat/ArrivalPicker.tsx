'use client';

import type { DriverCopy } from '@/constants/driver.copy';
import type { DriverLang } from '@/types/driver-chat.types';
import { arrivalDays, hourText, hoursLeft } from '@/utils/driver-chat.utils';
import { ChoiceTile, Field, FieldError, INPUT_CLASS } from './parts';

export interface Arrival {
  day: string;
  /** '' until chosen. */
  hour: string;
}

/** Both chosen, and still to come (the page may have been open for hours). */
export const arrivalReady = (a: Arrival) => !!a.day && a.hour !== '' && hoursLeft(a.day).includes(Number(a.hour));

/** When the truck reaches the drop: tap a day, pick an hour. All in India time. */
export function ArrivalPicker({
  value,
  onChange,
  missing,
  lang,
  t,
}: {
  value: Arrival;
  onChange: (a: Arrival) => void;
  missing: boolean;
  lang: DriverLang;
  t: DriverCopy;
}) {
  const hours = value.day ? hoursLeft(value.day) : Array.from({ length: 24 }, (_, h) => h);
  const parts = [
    { key: 'early', label: t.eta.lateNight, from: 0, to: 3 },
    { key: 'morning', label: t.eta.morning, from: 4, to: 11 },
    { key: 'afternoon', label: t.eta.afternoon, from: 12, to: 15 },
    { key: 'evening', label: t.eta.evening, from: 16, to: 19 },
    { key: 'night', label: t.eta.night, from: 20, to: 23 },
  ].map((p) => ({ ...p, hours: hours.filter((h) => h >= p.from && h <= p.to) }));

  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="mb-1.5 text-base font-bold">{t.eta.title}</legend>
        <div className="grid grid-cols-3 gap-2">
          {arrivalDays(lang).map((d) => (
            <ChoiceTile
              key={d.day}
              name="day"
              checked={value.day === d.day}
              onPick={() =>
                onChange({ day: d.day, hour: hoursLeft(d.day).includes(Number(value.hour)) ? value.hour : '' })
              }
            >
              <span>{d.offset === 0 ? t.eta.today : d.offset === 1 ? t.eta.tomorrow : d.weekday}</span>
              <span className="text-sm font-semibold">{d.date}</span>
            </ChoiceTile>
          ))}
        </div>
      </fieldset>
      <Field id="driver-hour" label={t.eta.time}>
        <select
          id="driver-hour"
          value={value.hour}
          aria-invalid={missing}
          aria-describedby={missing ? 'driver-arrival-err' : undefined}
          onChange={(e) => onChange({ ...value, hour: e.target.value })}
          className={INPUT_CLASS}
        >
          <option value="" disabled>
            {t.eta.pickTime}
          </option>
          {parts.map(
            (p) =>
              p.hours.length > 0 && (
                <optgroup key={p.key} label={p.label}>
                  {p.hours.map((h) => (
                    <option key={h} value={h}>
                      {hourText(h, lang, t.eta)}
                    </option>
                  ))}
                </optgroup>
              ),
          )}
        </select>
      </Field>
      {missing && <FieldError id="driver-arrival-err">{t.eta.missing}</FieldError>}
    </div>
  );
}
