import { api, ApiError } from '@/lib/api';
import type { TripDetail } from '@/types/trip.types';
import { STAGE_OF } from '@/constants/trip.constants';

export const stageOf = (status: string) => STAGE_OF[status] ?? 0;

/** The LR document on a shipment, if issued. E-way bills come from GET /trips/:id/eway (EwayBillList). */
export const riskText = (reason: string) => reason.charAt(0).toUpperCase() + reason.slice(1);

export const tripLr = (t: TripDetail) => t.documents.find((d) => d.kind === 'LR');

/** Sends a shipment action and returns field errors and a message instead of throwing. */
export async function tripRequest(path: string, json: unknown, method = 'POST') {
  try {
    await api(path, { method, json });
    return { ok: true as const };
  } catch (err) {
    return {
      ok: false as const,
      fields: err instanceof ApiError ? (err.body.fields ?? {}) : {},
      message: err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.',
    };
  }
}
