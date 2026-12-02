import type { BookingForm } from '@/types/booking.types';

/** Receiver name and mobile are stored together as one contact line, e.g. "Ravi, +91 98765 43210". */
export const phoneDigits = (s: string) => s.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');

export const receiverLine = (f: BookingForm) => {
  const d = phoneDigits(f.receiverPhone);
  const phone = d ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : '';
  return [f.receiverName.trim(), phone].filter(Boolean).join(', ');
};

/** "2027-03-31" → "Wed, 31 Mar". */
export const prettyDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

export const receiverPhoneError = (f: BookingForm) => {
  const d = phoneDigits(f.receiverPhone);
  return d && !/^[6-9]\d{9}$/.test(d) ? 'Enter a 10-digit Indian mobile number.' : '';
};

/** The request body: the receiver is sent as one contact line, and fields old drafts may carry are dropped. */
export const bookingBody = (form: BookingForm) => {
  const { receiverName: _n, receiverPhone: _p, ...rest } = form;
  // Old drafts may still carry a reference or a combined contact; neither is asked for any more.
  const {
    reference: _r,
    receiverContact: _c,
    ...clean
  } = rest as typeof rest & { reference?: string; receiverContact?: string };
  return { ...clean, receiverContact: receiverLine(form), weightTonnes: form.weightTonnes.trim() };
};
