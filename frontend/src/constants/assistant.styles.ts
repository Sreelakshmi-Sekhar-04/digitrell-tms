/**
 * The assistant's type scale and shared control looks, as class strings. Every size in the chat window comes from
 * here so nothing sits between the steps: header title 16, message text 14, chips and rows 13, supporting 12,
 * metadata 11, time 10, input 14 (16 on touch so iOS does not zoom). Colours are the Tailwind tokens only.
 * Variant classes are written out in full so Tailwind can see them.
 */
const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

export const TEXT = {
  title: 'text-[16px] font-bold leading-tight',
  body: 'text-[14px] leading-[1.45]',
  heading: 'text-[14px] font-bold leading-snug',
  subheading: 'text-[13px] font-bold leading-snug',
  option: 'text-[13px] leading-tight',
  support: 'text-[13px] leading-snug',
  small: 'text-[12px] leading-snug',
  meta: 'text-[11px] leading-snug',
  time: 'text-[10px] leading-none',
  input: `text-[14px] [@media(pointer:coarse)]:text-[16px]`,
} as const;

/**
 * One look for every choice: a pill, 32 px with a mouse, 40 px on touch. Outlined by default; the primary action and a
 * selected answer are filled dark teal and stay readable.
 */
const OPTION_BASE = `inline-flex min-h-[28px] max-w-full items-center gap-1.5 rounded-full border px-3 py-0.5 text-left text-[12.5px] leading-tight font-semibold transition-colors ${FOCUS} disabled:cursor-not-allowed disabled:opacity-60 [@media(pointer:coarse)]:min-h-[36px]`;
export const OPTION_CLASS = `${OPTION_BASE} border-line-strong bg-white text-ink shadow-[0_1px_1px_rgba(23,33,43,.04)] hover:border-brand hover:bg-brand-tint hover:text-brand-dark`;
// Selected has its own colour classes (not stacked on OPTION_CLASS): stacked Tailwind colours resolve by stylesheet order.
export const OPTION_SELECTED_CLASS = `${OPTION_BASE} border-brand-dark bg-brand-dark text-white hover:bg-brand disabled:opacity-90`;
export const optionClass = (selected: boolean) => (selected ? OPTION_SELECTED_CLASS : OPTION_CLASS);

/** Small count or note beside a choice. */
export const OPTION_HINT_CLASS = `rounded-full bg-brand-tint px-1.5 text-[11px] font-semibold leading-[16px] text-brand-dark`;
export const OPTION_HINT_SELECTED_CLASS = `rounded-full bg-white/25 px-1.5 text-[11px] font-semibold leading-[16px] text-white`;

const BTN_BASE = `inline-flex min-h-[32px] items-center justify-center gap-1.5 rounded-full px-4 ${TEXT.option} font-semibold ${FOCUS} disabled:cursor-not-allowed disabled:opacity-50 [@media(pointer:coarse)]:min-h-[40px]`;
export const BTN_PRIMARY_CLASS = `${BTN_BASE} bg-brand-dark text-white hover:bg-brand`;
export const BTN_SECONDARY_CLASS = `${BTN_BASE} border border-line-strong bg-white text-ink hover:border-brand hover:bg-brand-tint`;

export const INPUT_CLASS = `h-9 w-full rounded-btn border border-line-strong bg-white px-3 ${TEXT.input} text-ink ${FOCUS} [@media(pointer:coarse)]:h-10`;

/** Assistant cards: white, rounded, a thin border; the title is bold on white with a thin line under it. */
export const CARD_CLASS = 'overflow-hidden rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgba(23,33,43,.05)]';
export const CARD_HEAD_CLASS = 'flex flex-wrap items-center gap-2 border-b border-line-faint bg-white px-3.5 pb-1.5 pt-2.5';

/** The assistant's message card and the user's dark teal bubble. */
export const AI_BUBBLE_CLASS = 'rounded-2xl rounded-tl-md border border-line bg-white px-3.5 py-2.5 text-ink shadow-[0_1px_2px_rgba(23,33,43,.05)]';
export const USER_BUBBLE_CLASS = 'rounded-2xl rounded-br-md bg-brand-dark px-3.5 py-2 text-white';

/** Outlined and filled pill buttons inside cards (Confirm, Edit details, Cancel). */
export const PILL_PRIMARY_CLASS = '!rounded-full !border-brand-dark !bg-brand-dark !text-white hover:!bg-brand';
export const PILL_SECONDARY_CLASS = '!rounded-full !border-line-strong !bg-white !text-ink hover:!border-brand hover:!bg-brand-tint';

export const HEAD_BTN_CLASS = `inline-flex h-9 w-9 items-center justify-center rounded-full text-white/90 hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10`;
