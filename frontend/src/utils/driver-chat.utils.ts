import { IST_OFFSET_MS, istDate, istDayOf, nowIstLocal } from '@/utils/date.utils';
import type { DriverCopy } from '@/constants/driver.copy';
import type { DriverChatView, DriverLang, UpdateType } from '@/types/driver-chat.types';

export const DRIVER_LANGS: DriverLang[] = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'mr'];
export const asDriverLang = (s: string | null | undefined) => DRIVER_LANGS.find((l) => l === s) ?? null;

/** Puts names into a translated sentence: "Sent to {carrier}". */
export const fillCopy = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

// ---------- the language chosen on this phone, per link ----------

/** A short hash (FNV-1a), so the link's secret token is not left in storage. */
const langKey = (token: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < token.length; i++) h = Math.imul(h ^ token.charCodeAt(i), 0x01000193);
  return `dtms.driver.lang.${(h >>> 0).toString(16)}`;
};
export function savedLang(token: string): DriverLang | null {
  try {
    return asDriverLang(window.localStorage.getItem(langKey(token)));
  } catch {
    return null;
  }
}
export function saveLang(token: string, lang: DriverLang) {
  try {
    window.localStorage.setItem(langKey(token), lang);
  } catch {
    /* no storage here: the choice lasts while the page is open */
  }
}

// ---------- India time, whatever the phone's own zone ----------

const TZ = 'Asia/Kolkata';
/** Words in the driver's language, digits always 0-9 as on number plates and phones. */
const locale = (lang: DriverLang) => `${lang}-IN-u-nu-latn`;

type DayWords = DriverCopy['eta'];
/** The part of the day an hour is in, as drivers say it: "शाम 6" is 6 pm. */
const dayPart = (h: number, w: DayWords) =>
  h < 4 ? w.lateNight : h < 12 ? w.morning : h < 16 ? w.afternoon : h < 20 ? w.evening : w.night;
const h12 = (h: number) => h % 12 || 12;

/** An hour in India: "6 pm" in English, "शाम 6" in the other languages. In a sentence, pass a no-break space. */
export const hourText = (h: number, lang: DriverLang, w: DayWords, minutes?: number, space = ' ') => {
  const at = minutes === undefined ? String(h12(h)) : `${h12(h)}:${String(minutes).padStart(2, '0')}`;
  return lang === 'en' ? `${at}${space}${h < 12 ? 'am' : 'pm'}` : `${dayPart(h, w)}${space}${at}`;
};

/** A moment's time of day in India, the way the language says it, kept on one line. */
const clock = (d: Date, lang: DriverLang, w: DayWords) => {
  const india = new Date(d.getTime() + IST_OFFSET_MS);
  return hourText(india.getUTCHours(), lang, w, india.getUTCMinutes(), '\u00a0');
};

/** "4:30 pm" today, "18 December, 4:30 pm" on another day; the month in full, in the language. */
export function whenText(iso: string, lang: DriverLang, w: DayWords) {
  const d = new Date(iso);
  if (istDayOf(d) === istDate()) return clock(d, lang, w);
  return `${d.toLocaleDateString(locale(lang), { day: 'numeric', month: 'long', timeZone: TZ })}, ${clock(d, lang, w)}`;
}

/** The moment an hour of a day in India is, as an ISO time. */
export const istHourIso = (day: string, hour: number) =>
  new Date(`${day}T${String(hour).padStart(2, '0')}:00:00+05:30`).toISOString();

/** The hours still to come on a day in India. */
export function hoursLeft(day: string): number[] {
  const now = nowIstLocal();
  const from = day === now.slice(0, 10) ? Number(now.slice(11, 13)) + 1 : 0;
  return Array.from({ length: 24 }, (_, h) => h).filter((h) => h >= from);
}

/** The next nine days in India that still have an hour left, with a short weekday and date. */
export const arrivalDays = (lang: DriverLang) =>
  Array.from({ length: 9 }, (_, offset) => ({ offset, day: istDate(offset) }))
    .filter(({ day }) => hoursLeft(day).length > 0)
    .map(({ offset, day }) => {
      const noon = new Date(`${day}T12:00:00+05:30`);
      const part = (o: Intl.DateTimeFormatOptions) => noon.toLocaleDateString(locale(lang), { ...o, timeZone: TZ });
      return { offset, day, weekday: part({ weekday: 'short' }), date: part({ day: 'numeric', month: 'long' }) };
    });

// ---------- updates ----------

/** Whether an update is already in (from an earlier try or from the carrier), or no longer possible. */
export function isSettled(type: UpdateType, before: DriverChatView, now: DriverChatView) {
  const count = (v: DriverChatView) => v.timeline.filter((e) => e.type === type).length;
  if (type.startsWith('PROBLEM_')) return count(now) > count(before) || !now.canReportProblem;
  if (type === 'LOCATION') return count(now) > count(before) || !now.canShareLocation;
  return now.step !== before.step;
}

/** Digits only, up to 6. Numbers typed in an Indian script are turned into 0-9. */
export const digitsOnly = (s: string) =>
  s
    .replace(/[०-९௦-௯౦-౯೦-೯൦-൯]/g, (c) => String((c.charCodeAt(0) - 0x966) % 0x80))
    .replace(/\D/g, '')
    .slice(0, 6);

// ---------- the POD photo ----------

/** The largest file the server takes (POD_MAX_FILE). */
export const POD_MAX_BYTES = 5 * 1024 * 1024;
const PHOTO_MAX_SIDE = 2000;

/** The photo as a JPG of at most 2000 px. Null when this phone cannot read it. */
export async function shrinkPhoto(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
