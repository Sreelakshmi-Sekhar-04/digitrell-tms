import { api } from '@/lib/api';
import type { DriverEventType, DriverTrip, ProblemKind } from '@/types/driver.types';

/** The driver's update calls (docs/carrier/driver-app.md). Each throws an ApiError the screen shows as is. */
const base = (id: string) => `/driver/trips/${id}`;

export const acknowledge = (id: string) => api(`${base(id)}/ack`, { method: 'POST' });

export const sendEvent = (id: string, type: DriverEventType) =>
  api(`${base(id)}/events`, { method: 'POST', json: { type } });

export const markDelivered = (id: string, body: { goodQty: number; damagedQty: number; shortQty: number; remarks?: string; otp?: string }) =>
  api(`${base(id)}/delivered`, { method: 'POST', json: body });

/** Where the consignee's delivery code stands now (status only). */
export const deliveryCodeStatus = async (id: string) => (await api<{ trip: DriverTrip }>(base(id))).trip.deliveryCode;

/** Sends the consignee a new delivery code, then says where it stands. */
export async function resendDeliveryCode(id: string) {
  await api(`${base(id)}/delivery-code`, { method: 'POST' });
  return deliveryCodeStatus(id);
}

/** `eta`: a new arrival time, with a delay only; its reason and the place are sent with it. */
export const reportProblem = (
  id: string,
  body: { kind: ProblemKind; description: string; eta?: string; location?: string; reason?: { category: string; note: string } },
) =>
  api(`${base(id)}/problem`, { method: 'POST', json: body });

export function uploadPod(id: string, photo: File, remarks?: string) {
  const form = new FormData();
  form.append('photo', photo);
  if (remarks) form.append('remarks', remarks);
  return api(`${base(id)}/pod`, { method: 'POST', body: form });
}

// ---------- Money, profile and leave ----------

export function addExpense(tripId: string, body: { type: string; amount: string; note: string }, receipt: File) {
  const form = new FormData();
  form.append('type', body.type);
  form.append('amount', body.amount);
  if (body.note) form.append('note', body.note);
  form.append('receipt', receipt);
  return api(`${base(tripId)}/expenses`, { method: 'POST', body: form });
}

export const withdrawExpense = (id: string) => api(`/driver/expenses/${id}`, { method: 'DELETE' });

export const requestUpi = (upiId: string) => api('/driver/profile/upi', { method: 'POST', json: { upiId } });

export function uploadLicence(photo: File) {
  const form = new FormData();
  form.append('photo', photo);
  return api('/driver/profile/licence', { method: 'POST', body: form });
}

export const requestLeave = (body: { from: string; to: string; reason: string }) =>
  api('/driver/leaves', { method: 'POST', json: body });

export const cancelLeave = (id: string) => api(`/driver/leaves/${id}/cancel`, { method: 'POST', json: {} });

export const changePassword = (currentPassword: string, newPassword: string) =>
  api('/auth/change-password', { method: 'POST', json: { currentPassword, newPassword } });
