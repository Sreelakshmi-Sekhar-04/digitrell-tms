'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { istDate } from '@/utils/date.utils';
import { MAX_DAYS_AHEAD } from '@/utils/assistant-schedule.utils';
import { dayLabel, timeLabel } from '@/utils/assistant-talk/parse';
import type { PickupSlots } from '@/types/assistant.types';

interface Props {
  /** The day to start on (YYYY-MM-DD). */
  date: string;
  /** The chosen slot, when there is one ("09:00"). */
  value?: string | null;
  /** The usual reporting time: its slot is marked. */
  usualTime?: string | null;
  /** Reads the slots of a day (the booking page by address id, the chat by place label). */
  load: (date: string) => Promise<PickupSlots>;
  /** A free slot was chosen. */
  onPick: (date: string, time: string) => void;
  /** The day changed (the page keeps its date field in step). */
  onDate?: (date: string) => void;
  disabled?: boolean;
  /** Slots shown before "View more". */
  initial?: number;
  /** Show the quick days and date picker (the booking page has its own date field). */
  showDays?: boolean;
}

const CHIP = 'inline-flex min-h-[32px] items-center gap-1 rounded-full border px-3 text-[13px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:min-h-[40px]';
const FREE = `${CHIP} border-line-strong bg-white text-ink hover:border-brand hover:bg-brand-tint`;
const ON = `${CHIP} border-brand bg-brand text-white`;
const FULL = `${CHIP} cursor-not-allowed border-dashed border-line bg-canvas text-ink-muted line-through`;

/** The next few days as quick choices: Today, Tomorrow and the two after. */
const quickDays = () => [0, 1, 2, 3].map((i) => istDate(i));
/** "Today", "Tomorrow", else "Fri 19 Dec". */
export function dayWords(d: string): string {
  if (d === istDate(0)) return 'Today';
  if (d === istDate(1)) return 'Tomorrow';
  const wd = new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  return `${wd} ${dayLabel(d)}`;
}

/**
 * Pickup date and slot in one place: the day (quick chips or a date picker) and the free 1-hour slots at the pickup on
 * that day, from the server (the address's working hours and bookings already there). Full slots show but cannot be
 * chosen; a day with nothing free offers the next days that have a slot.
 */
/** "today", "tomorrow" or "on Sat 19 Dec". */
const onDay = (d: string) => {
  const w = dayWords(d);
  return /^(Today|Tomorrow)$/.test(w) ? w.toLowerCase() : `on ${w}`;
};

export function SlotPicker({ date, value, usualTime, load, onPick, onDate, disabled, initial = 6, showDays = true }: Props) {
  const [day, setDay] = useState(date);
  const [data, setData] = useState<PickupSlots | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [all, setAll] = useState(false);
  const seq = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  const read = useCallback(async (d: string) => {
    const mine = ++seq.current;
    setLoading(true);
    setError(false);
    try {
      const r = await loadRef.current(d);
      if (mine === seq.current) setData(r);
    } catch {
      if (mine === seq.current) setError(true);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setDay(date);
  }, [date]);
  useEffect(() => {
    setAll(false);
    void read(day);
  }, [day, read]);

  const choose = (d: string) => {
    setDay(d);
    onDate?.(d);
  };
  const days = quickDays();
  const slots = data?.date === day ? data.slots : [];
  // The usual time first in view: slots are in time order, the usual one is marked.
  const shown = all ? slots : slots.slice(0, initial);

  return (
    <div data-testid="slot-picker" className="flex flex-col gap-2">
      {showDays && (
      <div role="group" aria-label="Pickup date" className="flex flex-wrap items-center gap-1.5">
        {days.map((d) => (
          <button key={d} type="button" disabled={disabled} data-testid="slot-day" data-date={d} aria-pressed={d === day} className={d === day ? ON : FREE} onClick={() => choose(d)}>
            {dayWords(d)}
          </button>
        ))}
        <label className="inline-flex items-center gap-1 text-[13px] text-ink-soft">
          <span className="sr-only">Pick a pickup date</span>
          <input
            type="date"
            data-testid="slot-date"
            aria-label="Pickup date"
            disabled={disabled}
            min={istDate(0)}
            max={istDate(MAX_DAYS_AHEAD)}
            value={day}
            onChange={(e) => e.target.value && choose(e.target.value)}
            className="h-8 rounded-btn border border-line-strong bg-white px-2 text-[13px] [@media(pointer:coarse)]:h-10"
          />
        </label>
      </div>
      )}

      <div aria-live="polite" className="flex flex-col gap-1.5">
        <p className="text-[12.5px] font-semibold text-ink-soft">
          Available time slots{data && data.date === day && data.hoursKnown && data.hours ? ` · open ${data.hours}` : ''}
        </p>
        {loading && <p data-testid="slot-loading" className="text-[13px] text-ink-muted">Checking free slots…</p>}
        {error && !loading && (
          <p role="alert" data-testid="slot-error" className="text-[13px] text-tone-danger">
            I couldn&apos;t load the slots.{' '}
            <button type="button" className="font-semibold underline" onClick={() => void read(day)}>
              Try again
            </button>
          </p>
        )}
        {!loading && !error && data?.date === day && (
          <>
            {!data.hoursKnown && (
              <p data-testid="slot-hours-unknown" className="text-[12.5px] text-ink-muted">
                Working hours aren&apos;t saved for {data.address}, so every hour is shown.
              </p>
            )}
            {slots.length > 0 && (
              <div role="group" aria-label="Time slots" className="flex flex-wrap gap-1.5">
                {shown.map((s) => {
                  const on = value === s.time;
                  const usual = usualTime === s.time;
                  return (
                    <button
                      key={s.time}
                      type="button"
                      data-testid="slot"
                      data-time={s.time}
                      data-available={s.available}
                      disabled={disabled || !s.available}
                      aria-pressed={on}
                      title={s.available ? undefined : 'Full: no loading bay is free in this hour'}
                      className={!s.available ? FULL : on ? ON : FREE}
                      onClick={() => onPick(day, s.time)}
                    >
                      {timeLabel(s.time)}
                      {!s.available && <span className="no-underline">· Full</span>}
                      {s.available && usual && <span className="rounded-full bg-brand-tint px-1.5 text-[11px] font-semibold text-brand-dark">Usual</span>}
                    </button>
                  );
                })}
                {!all && slots.length > shown.length && (
                  <button type="button" data-testid="slot-more" className={`${CHIP} border-dashed border-line-strong bg-white text-ink-soft`} onClick={() => setAll(true)}>
                    View more
                  </button>
                )}
              </div>
            )}
            {!slots.some((s) => s.available) && (
              <div data-testid="slot-none" className="flex flex-col gap-1.5">
                <p className="text-[13px] text-ink">
                  {slots.length ? `Every slot at ${data.address} is full ${onDay(day)}.` : `No slots are left at ${data.address} ${onDay(day)}.`}
                  {data.alternatives.length ? ' These are the next free ones:' : ' Try another date.'}
                </p>
                {data.alternatives.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {data.alternatives.map((a) => (
                      <button key={a.date} type="button" data-testid="slot-alternative" disabled={disabled} className={FREE} onClick={() => onPick(a.date, a.time)}>
                        {dayWords(a.date)}, {timeLabel(a.time)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
