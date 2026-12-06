import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { DRAFT_KEY, EMPTY_BOOKING, emptyMaterial } from '@/constants/booking.constants';
import { istDate, nowIstLocal } from '@/utils/date.utils';
import type { BookingForm } from '@/types/booking.types';

function loadDraft(): BookingForm | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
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
    if (d.pickupDate < istDate(0)) return { ...d, pickupDate: istDate(1), reportingAt: '' };
    // A saved reporting time that has already passed is cleared (the shipper picks a new one).
    return d.reportingAt && d.reportingAt < nowIstLocal() ? { ...d, reportingAt: '' } : d;
  } catch {
    return null;
  }
}

export function clearBookingDraft() {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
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
  const [form, setForm] = useState<BookingForm>(EMPTY_BOOKING);
  const [restoredMore, setRestoredMore] = useState(false);
  // Saving waits until the draft has been read: otherwise the empty first render would overwrite
  // it (React runs mount effects twice in development, so the second read would find it empty).
  const [draftRead, setDraftRead] = useState(false);
  useEffect(() => {
    const d = loadDraft();
    if (d) {
      setForm(d);
      if (d.receiverName || d.receiverPhone || d.notes) setRestoredMore(true);
    }
    setDraftRead(true);
  }, []);
  useEffect(() => {
    if (!draftRead) return;
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
    } catch {
      /* draft is a convenience only */
    }
  }, [form, draftRead]);
  return { form, setForm, restoredMore };
}
