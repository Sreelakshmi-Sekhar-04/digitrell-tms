export const timeIST = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });

export const dateShort = (iso: string | null) =>
  iso
    ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : '—';

export const dateTimeIST = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });

/** "18 min", "1 h 05 min", "2 days" since a time. */
export function ago(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'under 1 min';
  if (mins < 60) return `${mins} min`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min`;
  const d = Math.floor(mins / (24 * 60));
  return `${d} day${d > 1 ? 's' : ''}`;
}

/** India Standard Time is UTC+5:30. */
export const IST_OFFSET_MS = 5.5 * 3600_000;

/** Today in India (YYYY-MM-DD), shifted by `offsetDays`. */
export const istDate = (offsetDays = 0) =>
  new Date(Date.now() + IST_OFFSET_MS + offsetDays * 86400_000).toISOString().slice(0, 10);

/** Right now in India as YYYY-MM-DDTHH:mm, the format of a datetime-local input. */
export const nowIstLocal = () => new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 16);

/** Calendar day in India (YYYY-MM-DD) of a given moment. */
export const istDayOf = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** A datetime-local value typed as India time (pairs with nowIstLocal), as an ISO string; whatever the device's zone. */
export const istLocalToIso = (local: string) => (local ? new Date(`${local}:00+05:30`).toISOString() : undefined);

/** A datetime-local input value as an ISO string, or undefined when empty. */
export const localToIso = (local: string) => (local ? new Date(local).toISOString() : undefined);

/** "morning", "afternoon" or "evening" by the hour in India. */
export function istGreeting() {
  const h = Number(new Date().toLocaleString('en-IN', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }));
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}
