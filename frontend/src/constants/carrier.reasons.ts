/** Reasons a carrier can give for a delay. Keys match CARRIER_REASONS in backend/src/constants/trip-reason.constants.ts. */
export const CARRIER_REASON_OPTIONS = [
  { value: 'BREAKDOWN', label: 'Breakdown' },
  { value: 'TRAFFIC', label: 'Traffic' },
  { value: 'WEATHER', label: 'Weather' },
  { value: 'PICKUP_LOADING_DELAY', label: 'Delay at pickup / loading' },
  { value: 'DROP_UNLOADING_DELAY', label: 'Delay at drop / unloading' },
  { value: 'CHECKPOST_DOCUMENTS', label: 'Checkpost or documents' },
  { value: 'DRIVER_ISSUE', label: 'Driver issue' },
  { value: 'ACCIDENT', label: 'Accident' },
  { value: 'OTHER', label: 'Other' },
] as const;

const SLIP_MS = 30 * 60 * 1000;

/**
 * Hint only (the server decides): a new ETA needs a reason when it is later than the promised ETA, or at least
 * 30 minutes later than the last ETA. Same rule as reasonRequired() in the backend.
 */
export function etaNeedsReason(newEtaLocal: string, promised: string | null, last: string | null): boolean {
  const t = newEtaLocal ? new Date(newEtaLocal).getTime() : NaN;
  if (Number.isNaN(t)) return false;
  if (promised && t > new Date(promised).getTime()) return true;
  return !!last && t >= new Date(last).getTime() + SLIP_MS;
}
