import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { DRAFT_KEY, EMPTY_BOOKING, draftKey, emptyMaterial } from '@/constants/booking.constants';
import { useAuth } from '@/lib/auth';
import { istDate, nowIstLocal } from '@/utils/date.utils';
import type { BookingForm } from '@/types/booking.types';

function loadDraft(userId: string): BookingForm | null {
  try {
    // A draft from before drafts were per user moves, once, to the user who opens the form.
    const old = window.localStorage.getItem(DRAFT_KEY);
    if (old) {
      if (!window.localStorage.getItem(draftKey(userId))) window.localStorage.setItem(draftKey(userId), old);
      window.localStorage.removeItem(DRAFT_KEY);
    }
    const raw = window.localStorage.getItem(draftKey(userId));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<BookingForm> & { weightTonnes?: string; material?: string };
    const d = { ...EMPTY_BOOKING, ...saved }; // drafts saved before a field existed
    // Drafts from before the unit picker kept the weight in tonnes.
    if (!saved.weight && saved.weightTonnes) Object.assign(d, { weight: saved.weightTonnes, weightUnit: 't' });
    delete (d as { weightTonnes?: string }).weightTonnes;
    // Drafts from before quantities were kept had one material line: each name becomes a row with no quantity.
    if (!Array.isArray(saved.materials) || !saved.materials.length) {
      const names = (saved.material ?? '')
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean);
      d.materials = names.length ? names.map((name) => ({ ...emptyMaterial(), name })) : [emptyMaterial()];
    }
    delete (d as { material?: string }).material;
    if (d.pickupDate < istDate(0)) return { ...d, pickupDate: istDate(1), reportingAt: '', expectedDeliveryAt: '' };
    if (d.expectedDeliveryAt && d.expectedDeliveryAt < nowIstLocal()) d.expectedDeliveryAt = '';
    // A saved reporting time that has already passed is cleared (the shipper picks a new one).
    return d.reportingAt && d.reportingAt < nowIstLocal() ? { ...d, reportingAt: '' } : d;
  } catch {
    return null;
  }
}

export function clearBookingDraft(userId: string | undefined) {
  if (!userId) return;
  try {
    window.localStorage.removeItem(draftKey(userId));
  } catch {
    /* ignore */
  }
}

/** The shipment form, restored from and saved to this device as the shipper types. */
export function useBookingDraft(): {
  form: BookingForm;
  setForm: Dispatch<SetStateAction<BookingForm>>;
  /** True when the restored draft already has receiver details, so that section opens. */
  restoredMore: boolean;
} {
  const userId = useAuth().user?.id;
  const [form, setForm] = useState<BookingForm>(EMPTY_BOOKING);
  const [restoredMore, setRestoredMore] = useState(false);
  // Saving waits until the draft has been read: otherwise the empty first render would overwrite
  // it (React runs mount effects twice in development, so the second read would find it empty).
  const readFor = useRef<string | null>(null);
  const [draftRead, setDraftRead] = useState<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    const d = loadDraft(userId);
    if (d) setForm(d);
    else if (readFor.current && readFor.current !== userId) setForm(EMPTY_BOOKING); // another user: never the last one's form
    readFor.current = userId;
    setRestoredMore(!!(d && (d.receiverName || d.receiverPhone || d.notes)));
    setDraftRead(userId);
  }, [userId]);
  useEffect(() => {
    if (!userId || draftRead !== userId) return;
    try {
      window.localStorage.setItem(draftKey(userId), JSON.stringify(form));
    } catch {
      /* draft is a convenience only */
    }
  }, [form, draftRead, userId]);
  return { form, setForm, restoredMore };
}
